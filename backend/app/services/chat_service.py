"""The chat: a message becomes a list of asks, and each ask becomes something the user can check and confirm.

The AI only says what was asked for (chat_prompt.py). Which payment, transaction or account is meant, and what it would
become, is worked out here by fixed rules. Nothing is saved: that happens through the usual endpoints once the user
has confirmed.
"""

from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import InvalidRequest, SourceUnavailable
from app.schemas.chat import ChatAnswer, HeardAsk, HeardChat
from app.schemas.spoken_investments import HeardInvestment, InvestmentDraft
from app.schemas.voice import Heard, VoiceDraft
from app.services import (
    account_service,
    chat_parts,
    chat_prompt,
    entry_service,
    spoken_investments,
    voice_checks,
    voice_models,
    voice_request_service,
    voice_workflow,
)
from app.services.rate_limiter import chat_throttle, voice_throttle
from app.services.voice_checks import Situation, SpokenAccount
from app.utils.audio import check_recording
from app.utils.dates import today

MOST_ASKS = 12
MOST_NEW = 5  # each new transaction or purchase takes a request of its own
TRADED = ("SIP", "TRADE", "HOLDING")


def answer(
    db: Session, user_id: int, message: str | bytes, earlier: list[str], sip_id: int | None = None
) -> ChatAnswer:
    """The message is a recording when it was spoken."""
    is_spoken = isinstance(message, bytes)
    if not settings.voice_enabled:
        raise SourceUnavailable("The chat is not set up on this server. Use the forms instead.")
    (voice_throttle if is_spoken else chat_throttle).take(user_id)
    if is_spoken:
        check_recording(message, settings.VOICE_INVESTMENT_SECONDS)
    now = _situation(db, user_id)
    voice_request_service.refuse_over_daily_limit(db, user_id, settings.VOICE_PER_DAY)
    voice_models.refuse_when_busy()

    # This saves, which also hands the database connection back while the models are working
    request_id = voice_request_service.start(db, user_id, None)
    try:
        text = voice_models.transcribe(message) if is_spoken else message
        heard, drafts = _listen(text, earlier, now) if any(map(str.isalnum, text)) else (None, {})
    except Exception:
        voice_request_service.finish(db, request_id, "FAILED", None, None)
        raise
    if heard is None:
        voice_request_service.finish(db, request_id, "SILENT", None, None)
        raise InvalidRequest("No words were heard. Check your microphone and try again.")
    voice_request_service.finish(db, request_id, "FILLED", text, heard)
    said = " ".join([text, *earlier])
    parts = chat_parts.Builder(db, user_id, now, said, request_id, sip_id).build(heard.asks[:MOST_ASKS], drafts)
    return ChatAnswer(request_id=request_id, transcript=text, parts=parts)


def _situation(db: Session, user_id: int) -> Situation:
    accounts = [
        SpokenAccount(item.id, item.name, item.type, item.bank, item.last4)
        for item in account_service.all_of(db, user_id)
        if item.closed_on is None
    ]
    last_used = entry_service.last_account(db, user_id)
    return Situation("EXPENSE", accounts, None, last_used, today(), has_button=False)


Drafts = dict[int, VoiceDraft | InvestmentDraft]


def _listen(text: str, earlier: list[str], now: Situation) -> tuple[HeardChat, Drafts]:
    """All that the models are asked. A new transaction, SIP or trade is filled in like one that was spoken."""
    heard = voice_models.extract(chat_prompt.instructions(now), chat_prompt.with_earlier(text, earlier), HeardChat)
    asks = heard.asks[:MOST_ASKS]
    new = [place for place, ask in enumerate(asks) if _is_new(ask, now)][:MOST_NEW]
    words = {place: text if len(asks) == 1 else _own_words(asks[place], text) for place in new}
    return heard, {place: _fill(asks[place], words[place], now) for place in new}


def _is_new(ask: HeardAsk, now: Situation) -> bool:
    return ask.do == "ADD" and (ask.thing in TRADED or (ask.thing == "TRANSACTION" and bool(now.accounts)))


def _own_words(ask: HeardAsk, text: str) -> str:
    """The part of the message it came from, as long as that really is a part of it."""
    words = (ask.words or "").strip()
    return words if words and words.casefold() in text.casefold() else text


def _fill(ask: HeardAsk, words: str, now: Situation) -> VoiceDraft | InvestmentDraft:
    if ask.thing == "TRANSACTION":
        return voice_checks.check(voice_models.extract(voice_workflow.instructions(now), words, Heard), words, now)
    found = voice_models.extract(spoken_investments.instructions(now), words, HeardInvestment)
    return spoken_investments.check(found, words, now)

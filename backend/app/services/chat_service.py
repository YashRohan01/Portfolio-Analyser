"""The chat: a message becomes a list of asks, and each ask becomes something the user can check and confirm.

The AI only says what was asked for (chat_prompt.py). Which payment, transaction or account is meant, and what it would
become, is worked out here by fixed rules. Nothing is saved: that happens through the usual endpoints once the user
has confirmed.
"""

import contextlib
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field

from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import InvalidRequest, SourceUnavailable
from app.schemas.chat import ChatAnswer, HeardAsk, HeardChat
from app.schemas.spoken_investments import HeardInvestment, InvestmentDraft
from app.schemas.voice import HeardSeveral, VoiceDraft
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
MOST_NEW = 5  # each new SIP or purchase takes a request of its own
MOST_TRANSACTIONS = 30  # which take one request together
TRADED = ("SIP", "TRADE", "HOLDING")


def answer(
    db: Session,
    user_id: int,
    message: str | bytes,
    earlier: list[str],
    sip_id: int | None = None,
    account_id: int | None = None,
    is_about_money: bool = False,
) -> ChatAnswer:
    """The message is a recording when it was spoken. The ids are what the open page is about."""
    is_spoken = isinstance(message, bytes)
    if not settings.voice_enabled:
        raise SourceUnavailable("The chat is not set up on this server. Use the forms instead.")
    (voice_throttle if is_spoken else chat_throttle).take(user_id)
    if is_spoken:
        check_recording(message, settings.VOICE_INVESTMENT_SECONDS)
    now = _situation(db, user_id, account_id)
    voice_request_service.refuse_over_daily_limit(db, user_id, settings.VOICE_PER_DAY)
    voice_models.refuse_when_busy()

    # This saves, which also hands the database connection back while the models are working
    request_id = voice_request_service.start(db, user_id, None)
    try:
        text = voice_models.transcribe(message) if is_spoken else message
        told = _listen(text, earlier, now, is_about_money) if any(map(str.isalnum, text)) else None
    except Exception:
        voice_request_service.finish(db, request_id, "FAILED", None, None)
        raise
    if told is None:
        voice_request_service.finish(db, request_id, "SILENT", None, None)
        raise InvalidRequest("No words were heard. Check your microphone and try again.")
    voice_request_service.finish(db, request_id, "FILLED", text, told.heard)
    said = " ".join([text, *earlier])
    builder = chat_parts.Builder(db, user_id, now, said, request_id, sip_id)
    parts = builder.build(told.heard.asks[:MOST_ASKS], told.investments, told.transactions)
    return ChatAnswer(request_id=request_id, transcript=text, parts=parts)


def _situation(db: Session, user_id: int, account_id: int | None) -> Situation:
    accounts = [
        SpokenAccount(item.id, item.name, item.type, item.bank, item.last4)
        for item in account_service.all_of(db, user_id)
        if item.closed_on is None
    ]
    page = next((item.id for item in accounts if item.id == account_id), None)
    last_used = entry_service.last_account(db, user_id)
    return Situation("EXPENSE", accounts, page, last_used, today(), has_button=False)


@dataclass
class Told:
    """What the models made of a message."""

    heard: HeardChat
    transactions: list[VoiceDraft] = field(default_factory=list)
    investments: dict[int, InvestmentDraft] = field(default_factory=dict)  # by the place of their ask


@contextlib.contextmanager
def _meanwhile(work: Callable, is_likely: bool):
    """Starts before it is known to be needed, where it probably is, so that the user waits for one answer, not two."""
    if not is_likely:
        yield work
        return
    pool = ThreadPoolExecutor(1)
    try:
        yield pool.submit(work).result
    finally:
        pool.shutdown(wait=False)


def _listen(text: str, earlier: list[str], now: Situation, is_about_money: bool) -> Told:
    """All that the models are asked. A new transaction, SIP or trade is filled in like one that was spoken."""
    with _meanwhile(lambda: _transactions(text, now), is_about_money and bool(now.accounts)) as transactions:
        heard = voice_models.extract(chat_prompt.instructions(now), chat_prompt.with_earlier(text, earlier), HeardChat)
        told, asks = Told(heard), heard.asks[:MOST_ASKS]
        if now.accounts and any(ask.do == "ADD" and ask.thing == "TRANSACTION" for ask in asks):
            told.transactions = transactions()
    new = [place for place, ask in enumerate(asks) if ask.do == "ADD" and ask.thing in TRADED][:MOST_NEW]
    for place in new:
        words = text if len(asks) == 1 else _own_words(asks[place], text)
        found = voice_models.extract(spoken_investments.instructions(now), words, HeardInvestment)
        told.investments[place] = spoken_investments.check(found, words, now)
    return told


def _transactions(text: str, now: Situation) -> list[VoiceDraft]:
    """One or many, in one request."""
    found = voice_models.extract(voice_workflow.instructions_for_several(now), text, HeardSeveral).transactions
    return voice_checks.check_each([(item.words, item) for item in found[:MOST_TRANSACTIONS]], text, now)


def _own_words(ask: HeardAsk, text: str) -> str:
    """The part of the message it came from, as long as that really is a part of it."""
    words = (ask.words or "").strip()
    return words if words and words.casefold() in text.casefold() else text

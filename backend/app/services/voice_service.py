"""Voice to transaction. Brings together the limits, the user's accounts, the workflow and the record of it."""

from collections.abc import Callable

from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import InvalidRequest, SourceUnavailable
from app.schemas.spoken_investments import InvestmentDraft, InvestmentDraftOut
from app.schemas.voice import VoiceDraft, VoiceDraftOut, VoiceSettings
from app.services import (
    account_service,
    entry_service,
    spoken_asset_service,
    voice_models,
    voice_request_service,
    voice_workflow,
)
from app.services.rate_limiter import voice_throttle
from app.services.voice_checks import Situation, SpokenAccount
from app.utils.audio import check_recording
from app.utils.dates import today


def voice_settings() -> VoiceSettings:
    return VoiceSettings(
        enabled=settings.voice_enabled,
        max_seconds=settings.VOICE_MAX_SECONDS,
        investment_seconds=settings.VOICE_INVESTMENT_SECONDS,
        sent_to=voice_models.names(),
    )


def _accounts(db: Session, user_id: int) -> list[SpokenAccount]:
    return [
        SpokenAccount(item.id, item.name, item.type, item.bank, item.last4)
        for item in account_service.all_of(db, user_id)
        if item.closed_on is None
    ]


def _situation(db: Session, user_id: int, kind: str | None, page_account_id: int | None) -> Situation:
    if page_account_id is not None:
        account_service.find_open(db, user_id, page_account_id)
    accounts = _accounts(db, user_id)
    if not accounts:
        raise InvalidRequest("Add an account first, then speak what you spend from it")
    last_used = entry_service.last_account(db, user_id)
    # Most of what is spoken is an expense, so without a button of its own that is where it starts
    return Situation(kind or "EXPENSE", accounts, page_account_id, last_used, today(), has_button=kind is not None)


def _check_limits(user_id: int, audio: bytes, max_seconds: int) -> None:
    if not settings.voice_enabled:
        raise SourceUnavailable("Voice is not set up on this server. Type it instead.")
    voice_throttle.take(user_id)  # used up even if the rest fails, because failed attempts cost as much
    check_recording(audio, max_seconds)


def _answer[Draft: VoiceDraft | InvestmentDraft](
    db: Session, user_id: int, kind: str | None, run: Callable[[], Draft | None]
) -> tuple[Draft, int]:
    """What the workflow made of the recording, and the id of its record."""
    voice_request_service.refuse_over_daily_limit(db, user_id, settings.VOICE_PER_DAY)
    voice_models.refuse_when_busy()

    # This saves, which also hands the database connection back while the models are working
    request_id = voice_request_service.start(db, user_id, kind)
    try:
        result = run()
    except Exception:
        voice_request_service.finish(db, request_id, "FAILED", None, None)
        raise
    if result is None:
        voice_request_service.finish(db, request_id, "SILENT", None, None)
        raise InvalidRequest("No words were heard. Check your microphone and try again.")
    voice_request_service.finish(db, request_id, "FILLED", result.transcript, result)
    return result, request_id


def draft(db: Session, user_id: int, audio: bytes, kind: str | None, account_id: int | None) -> VoiceDraftOut:
    """Every limit is checked before anything is sent."""
    _check_limits(user_id, audio, settings.VOICE_MAX_SECONDS)
    now = _situation(db, user_id, kind, account_id)
    result, request_id = _answer(db, user_id, kind, lambda: voice_workflow.run(audio, now))
    return VoiceDraftOut(**result.model_dump(), request_id=request_id)


def investment_draft(db: Session, user_id: int, audio: bytes) -> InvestmentDraftOut:
    """A SIP with everything that went differently, or purchases and sales. It works without any account."""
    _check_limits(user_id, audio, settings.VOICE_INVESTMENT_SECONDS)
    now = Situation("EXPENSE", _accounts(db, user_id), None, None, today(), has_button=False)
    result, request_id = _answer(db, user_id, None, lambda: voice_workflow.run_investment(audio, now))
    spoken_asset_service.find(db, user_id, result)
    return InvestmentDraftOut(**dict(result), request_id=request_id)

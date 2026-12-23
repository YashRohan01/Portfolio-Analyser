"""Voice to transaction. Brings together the limits, the user's accounts, the workflow and the record of it."""

from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import InvalidRequest, SourceUnavailable
from app.schemas.voice import VoiceDraftOut, VoiceSettings
from app.services import account_service, entry_service, voice_models, voice_request_service, voice_workflow
from app.services.rate_limiter import voice_throttle
from app.services.voice_checks import Situation, SpokenAccount
from app.utils.audio import check_recording
from app.utils.dates import today


def voice_settings() -> VoiceSettings:
    return VoiceSettings(
        enabled=settings.voice_enabled, max_seconds=settings.VOICE_MAX_SECONDS, sent_to=voice_models.names()
    )


def _situation(db: Session, user_id: int, kind: str | None, page_account_id: int | None) -> Situation:
    if page_account_id is not None:
        account_service.find_open(db, user_id, page_account_id)
    accounts = [
        SpokenAccount(item.id, item.name, item.type, item.bank, item.last4)
        for item in account_service.all_of(db, user_id)
        if item.closed_on is None
    ]
    if not accounts:
        raise InvalidRequest("Add an account first, then speak what you spend from it")
    last_used = entry_service.last_account(db, user_id)
    # Most of what is spoken is an expense, so without a button of its own that is where it starts
    return Situation(kind or "EXPENSE", accounts, page_account_id, last_used, today(), has_button=kind is not None)


def draft(db: Session, user_id: int, audio: bytes, kind: str | None, account_id: int | None) -> VoiceDraftOut:
    """Every limit is checked before anything is sent."""
    if not settings.voice_enabled:
        raise SourceUnavailable("Voice is not set up on this server. Type it instead.")
    voice_throttle.take(user_id)  # used up even if the rest fails, because failed attempts cost as much
    check_recording(audio, settings.VOICE_MAX_SECONDS)
    now = _situation(db, user_id, kind, account_id)
    voice_request_service.refuse_over_daily_limit(db, user_id, settings.VOICE_PER_DAY)
    voice_models.refuse_when_busy()

    # This saves, which also hands the database connection back while the models are working
    request_id = voice_request_service.start(db, user_id, kind)
    try:
        result = voice_workflow.run(audio, now)
    except Exception:
        voice_request_service.finish(db, request_id, "FAILED", None, None)
        raise
    if result is None:
        voice_request_service.finish(db, request_id, "SILENT", None, None)
        raise InvalidRequest("No words were heard. Check your microphone and try again.")
    voice_request_service.finish(db, request_id, "FILLED", result.transcript, result)
    return VoiceDraftOut(**result.model_dump(), request_id=request_id)

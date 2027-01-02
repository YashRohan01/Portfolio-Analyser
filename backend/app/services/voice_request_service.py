"""The record of what was spoken, or written in the chat: how many times today, the words, and whether it was saved."""

from datetime import datetime, time

from pydantic_core import to_jsonable_python
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.errors import NotFound, TooManyAttempts
from app.models import VoiceRequests
from app.schemas.chat import HeardChat
from app.schemas.spoken_investments import InvestmentDraft
from app.schemas.voice import VoiceDraft
from app.utils.dates import INDIA, today


def refuse_over_daily_limit(db: Session, user_id: int, per_day: int) -> None:
    midnight = datetime.combine(today(), time(), INDIA)
    used = db.scalar(select(func.count()).where(VoiceRequests.user_id == user_id, VoiceRequests.created_at >= midnight))
    if used >= per_day:
        raise TooManyAttempts(
            f"You have spoken or written to Kosh {per_day} times today. Use the forms instead, or try again tomorrow."
        )


def start(db: Session, user_id: int, button: str | None) -> int:
    request = VoiceRequests(user_id=user_id, button=button)
    db.add(request)
    db.commit()
    return request.id


def finish(
    db: Session,
    request_id: int,
    status: str,
    transcript: str | None,
    draft: VoiceDraft | InvestmentDraft | HeardChat | None,
) -> None:
    request = db.get(VoiceRequests, request_id)
    request.status, request.transcript = status, transcript
    request.fields = draft and to_jsonable_python(draft.model_dump(exclude={"transcript"}))
    db.commit()


def mark_saved(db: Session, user_id: int, request_id: int) -> None:
    """The caller commits."""
    request = db.get(VoiceRequests, request_id)
    if request is None or request.user_id != user_id:
        raise NotFound("Voice request not found")
    request.is_saved = True

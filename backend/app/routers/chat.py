from typing import Annotated

from fastapi import APIRouter, File, Form, UploadFile

from app.core.config import settings
from app.dependencies import CurrentUser, DbSession
from app.routers.public_ids import PublicIdRoute
from app.schemas.chat import ChatAnswer, MessageIn, Words
from app.schemas.ids import SipId
from app.services import chat_service
from app.utils.audio import largest

router = APIRouter(prefix="/chat", tags=["Chat"], route_class=PublicIdRoute)


@router.post("", response_model=ChatAnswer)
def write_message(details: MessageIn, user: CurrentUser, db: DbSession):
    """What the message asks for, ready to be checked. Saves nothing of it."""
    return chat_service.answer(db, user.id, details.text, details.earlier, details.sip_id)


@router.post("/spoken", response_model=ChatAnswer)
def speak_message(
    user: CurrentUser,
    db: DbSession,
    file: Annotated[UploadFile, File(description="16-bit mono WAV at 16 kHz")],
    earlier: Annotated[list[Words] | None, Form(max_length=3, description="What was said before, oldest first")] = None,
    sip_id: Annotated[SipId | None, Form(description="The SIP whose page is open")] = None,
):
    audio = file.file.read(largest(settings.VOICE_INVESTMENT_SECONDS) + 1)  # one more, so that too long is noticed
    return chat_service.answer(db, user.id, audio, earlier or [], sip_id)

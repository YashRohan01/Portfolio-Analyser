from typing import Annotated

from fastapi import APIRouter, File, Form, UploadFile

from app.core.config import settings
from app.dependencies import CurrentUser, DbSession
from app.routers.public_ids import PublicIdRoute
from app.schemas.entries import EntryKind
from app.schemas.ids import AccountId
from app.schemas.spoken_investments import InvestmentDraftOut
from app.schemas.voice import VoiceDraftOut, VoiceSettings
from app.services import voice_service
from app.utils.audio import largest

router = APIRouter(prefix="/voice", tags=["Voice"], route_class=PublicIdRoute)


@router.get("", response_model=VoiceSettings)
def get_voice_settings(_: CurrentUser):
    return voice_service.voice_settings()


@router.post("/transactions", response_model=VoiceDraftOut)
def fill_from_speech(
    user: CurrentUser,
    db: DbSession,
    file: Annotated[UploadFile, File(description="16-bit mono WAV at 16 kHz")],
    kind: Annotated[
        EntryKind | None, Form(description="The button that was pressed. Left out, the words decide")
    ] = None,
    account_id: Annotated[AccountId | None, Form(description="On the page of an account")] = None,
):
    """Fills in the form from what was said, once every 5 seconds. Saves no transaction."""
    audio = file.file.read(largest(settings.VOICE_MAX_SECONDS) + 1)  # one more, so that too long is noticed
    return voice_service.draft(db, user.id, audio, kind, account_id)


@router.post("/investments", response_model=InvestmentDraftOut)
def tell_investment(
    user: CurrentUser,
    db: DbSession,
    file: Annotated[UploadFile, File(description="16-bit mono WAV at 16 kHz")],
):
    """A SIP, or purchases and sales, from what was said. Shares the limits of the other one, and saves nothing."""
    audio = file.file.read(largest(settings.VOICE_INVESTMENT_SECONDS) + 1)
    return voice_service.investment_draft(db, user.id, audio)

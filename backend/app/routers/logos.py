from fastapi import APIRouter
from pydantic import BaseModel

from app.core.config import settings
from app.dependencies import CurrentUser

router = APIRouter(prefix="/logos", tags=["Logos"])


class LogoSource(BaseModel):
    client_id: str | None  # made to be seen: Brandfetch wants it in every picture address


@router.get("/source", response_model=LogoSource)
def get_logo_source(user: CurrentUser):
    """What the browser needs to load logos from Brandfetch, which only allows direct links."""
    return LogoSource(client_id=settings.BRANDFETCH_CLIENT_ID or None)

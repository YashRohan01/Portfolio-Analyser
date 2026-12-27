import logging
import re

from fastapi import APIRouter
from pydantic import BaseModel

from app.core.config import settings
from app.dependencies import CurrentUser

router = APIRouter(prefix="/logos", tags=["Logos"])
log = logging.getLogger(__name__)

CLIENT_ID = re.compile(r"1[A-Za-z0-9_-]{15,24}")


def client_id() -> str | None:
    """Without the spaces and quotes that a copied value can bring along."""
    return settings.BRANDFETCH_CLIENT_ID.strip(" \t\r\n'\"") or None


def check_client_id() -> None:
    """Say in the log why there are no logos. Brandfetch only refuses them in the browser, where nobody sees it."""
    value = client_id()
    if value is None:
        log.warning("BRANDFETCH_CLIENT_ID is empty, so most fund houses and companies show letters instead of a logo")
    elif not CLIENT_ID.fullmatch(value):
        log.warning("BRANDFETCH_CLIENT_ID doesn't look like a client ID, which starts with a 1. Is it the API key?")


class LogoSource(BaseModel):
    client_id: str | None  # made to be seen: Brandfetch wants it in every picture address


@router.get("/source", response_model=LogoSource)
def get_logo_source(user: CurrentUser):
    """What the browser needs to load logos from Brandfetch, which only allows direct links."""
    return LogoSource(client_id=client_id())

from datetime import date

from fastapi import APIRouter

from app.dependencies import CurrentUser, DbSession
from app.routers.public_ids import PublicIdRoute
from app.schemas.wealth import WealthOut, WealthPoint
from app.services import wealth_service

router = APIRouter(prefix="/wealth", tags=["Wealth"], route_class=PublicIdRoute)


@router.get("", response_model=WealthOut)
def get_wealth(user: CurrentUser, db: DbSession):
    """Everything owned less everything owed, this month so far, and what needs attention."""
    return wealth_service.overview(db, user.id)


@router.get("/timeline", response_model=list[WealthPoint])
def get_wealth_timeline(user: CurrentUser, db: DbSession, since: date | None = None, until: date | None = None):
    return wealth_service.timeline(db, user.id, since, until)

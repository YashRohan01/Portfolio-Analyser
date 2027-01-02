from fastapi import APIRouter

from app.dependencies import CurrentUser, DbSession
from app.routers.public_ids import PublicIdRoute
from app.schemas.widgets import WidgetsOut
from app.services import widget_service

router = APIRouter(prefix="/widgets", tags=["Widgets"], route_class=PublicIdRoute)


@router.get("", response_model=WidgetsOut)
def get_widgets(user: CurrentUser, db: DbSession):
    """The figures for the widgets of the Android app."""
    return widget_service.summary(db, user.id)

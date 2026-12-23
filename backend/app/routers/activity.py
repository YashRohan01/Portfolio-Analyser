from fastapi import APIRouter

from app.dependencies import CurrentUser, DbSession
from app.routers.public_ids import PublicIdRoute
from app.schemas.activity import ActivityPage, Area, UndoConfirmed, UndoIn, UndoneOut, UndoPlan
from app.schemas.ids import ActivityId
from app.schemas.pages import Paging
from app.services import activity_service

router = APIRouter(prefix="/activity", tags=["Activity"], route_class=PublicIdRoute)


@router.get("", response_model=ActivityPage)
def list_activity(user: CurrentUser, db: DbSession, paging: Paging, area: Area | None = None):
    """Everything the user added, changed and deleted, newest first."""
    return activity_service.list_page(db, user.id, paging, area)


@router.post("/undo/check", response_model=UndoPlan)
def check_undo(details: UndoIn, user: CurrentUser, db: DbSession):
    """What undoing these would take along, and whether it can be done. Changes nothing."""
    return activity_service.plan(db, user.id, details.ids)


@router.post("/undo", response_model=UndoneOut)
def undo(details: UndoConfirmed, user: CurrentUser, db: DbSession):
    """All of them or none."""
    return activity_service.undo(db, user.id, details.ids, details.later_count)


@router.post("/{activity_id}/put-back", response_model=UndoneOut)
def put_back(activity_id: ActivityId, user: CurrentUser, db: DbSession):
    """Take back an undo."""
    return activity_service.put_back(db, user.id, activity_id)

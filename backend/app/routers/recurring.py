from datetime import date

from fastapi import APIRouter

from app.dependencies import CurrentUser, DbSession
from app.routers.public_ids import PublicIdRoute
from app.schemas.ids import RecurringId
from app.schemas.pages import Paging
from app.schemas.payment_changes import PaymentChanges
from app.schemas.recurring import (
    LinkOut,
    PausedIn,
    PreviewOut,
    RecurringChange,
    RecurringNew,
    RecurringPage,
    RecurringPreview,
)
from app.schemas.schedule import LaterOut
from app.services import payment_change_service, recurring_service

router = APIRouter(prefix="/recurring", tags=["Recurring payments"], route_class=PublicIdRoute)


@router.get("", response_model=RecurringPage)
def list_recurring(user: CurrentUser, db: DbSession, paging: Paging):
    """Recurring payments, and the SIPs, deposits and EMIs that repeat by themselves."""
    return recurring_service.list_page(db, user.id, paging)


@router.get("/links", response_model=list[LinkOut])
def list_links(user: CurrentUser, db: DbSession):
    """What a recurring payment can go into."""
    return recurring_service.links(db, user.id)


@router.post("/preview", response_model=PreviewOut)
def preview_recurring(details: RecurringPreview, user: CurrentUser):
    """How many payments lie in the past, before anything is saved."""
    return recurring_service.preview(details)


@router.post("", status_code=204)
def add_recurring(details: RecurringNew, user: CurrentUser, db: DbSession):
    recurring_service.add(db, user.id, details)


@router.post("/changes", status_code=204)
def change_payments(details: PaymentChanges, user: CurrentUser, db: DbSession):
    """New terms for SIPs, recurring payments and EMIs, one or many at once. All of them are changed, or none."""
    payment_change_service.apply(db, user.id, details.changes, details.voice_request_id)


@router.put("/{recurring_id}", status_code=204)
def change_recurring(recurring_id: RecurringId, details: RecurringChange, user: CurrentUser, db: DbSession):
    """From the next payment on. `start_date` is the day of that one."""
    recurring_service.change(db, user.id, recurring_id, details)


@router.get("/{recurring_id}/after", response_model=LaterOut)
def count_later(recurring_id: RecurringId, day: date, user: CurrentUser, db: DbSession):
    """The payments recorded after a day, before that becomes the end."""
    return recurring_service.later(db, user.id, recurring_id, day)


@router.put("/{recurring_id}/paused", status_code=204)
def pause_recurring(recurring_id: RecurringId, details: PausedIn, user: CurrentUser, db: DbSession):
    recurring_service.set_paused(db, user.id, recurring_id, details.paused)


@router.post("/{recurring_id}/skip", status_code=204)
def skip_recurring(recurring_id: RecurringId, user: CurrentUser, db: DbSession):
    """Leave out the next payment."""
    recurring_service.skip_next(db, user.id, recurring_id)


@router.delete("/{recurring_id}", status_code=204)
def delete_recurring(recurring_id: RecurringId, user: CurrentUser, db: DbSession):
    """What it has paid so far stays."""
    recurring_service.delete(db, user.id, recurring_id)

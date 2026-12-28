from datetime import date

from fastapi import APIRouter, BackgroundTasks

from app.dependencies import CurrentUser, DbSession
from app.routers.public_ids import PublicIdRoute
from app.schemas.ids import InstallmentId, SipId
from app.schemas.pages import Paging
from app.schemas.schedule import LaterOut
from app.schemas.sips import (
    AddedDate,
    InstallmentChange,
    InstallmentPage,
    InstallmentsChange,
    SipChange,
    SipCreate,
    SipDetail,
    SipKind,
    SipOut,
    SipPage,
    SipPlan,
    SipPreview,
)
from app.schemas.spoken_investments import ToldDates, ToldPlan
from app.schemas.trades import TradeTotals
from app.services import fund_portfolio_service, sip_service, told_dates_service

router = APIRouter(prefix="/sips", tags=["SIPs"], route_class=PublicIdRoute)


@router.post("/preview", response_model=SipPreview)
def preview_sip(plan: SipPlan, user: CurrentUser, db: DbSession, paging: Paging):
    """The purchase dates, page by page, before anything is saved."""
    return sip_service.preview(db, plan, paging)


@router.post("/preview/told", response_model=ToldDates)
def fit_told_dates(told: ToldPlan, user: CurrentUser, db: DbSession):
    """Finds the planned purchases that somebody said went differently, and the place of what they bought and sold."""
    return told_dates_service.fit(db, told)


@router.post("/totals", response_model=TradeTotals)
def get_sip_totals(details: SipCreate, user: CurrentUser, db: DbSession):
    """What would be invested and held after creating it. Saves nothing."""
    return sip_service.totals(db, user.id, details)


@router.post("", response_model=SipOut, status_code=201)
def create_sip(details: SipCreate, user: CurrentUser, db: DbSession, background: BackgroundTasks):
    if details.scheme_code is not None:
        background.add_task(fund_portfolio_service.ensure, details.scheme_code)
    return sip_service.create(db, user.id, details)


@router.get("", response_model=SipPage)
def list_sips(user: CurrentUser, db: DbSession, paging: Paging, kind: SipKind | None = None):
    """All of them, or only those in funds, stocks or ETFs."""
    return sip_service.list_page(db, user.id, paging, kind)


@router.get("/{sip_id}", response_model=SipDetail)
def get_sip(sip_id: SipId, user: CurrentUser, db: DbSession):
    return sip_service.detail(db, user.id, sip_id)


@router.patch("/{sip_id}", response_model=SipOut)
def change_sip(sip_id: SipId, details: SipChange, user: CurrentUser, db: DbSession):
    """Change the size, the schedule or the end date, pause, resume or stop."""
    return sip_service.change(db, user.id, sip_id, details)


@router.delete("/{sip_id}", status_code=204)
def delete_sip(sip_id: SipId, user: CurrentUser, db: DbSession, with_transactions: bool = False):
    sip_service.remove(db, user.id, sip_id, with_transactions)


@router.get("/{sip_id}/after", response_model=LaterOut)
def count_later(sip_id: SipId, day: date, user: CurrentUser, db: DbSession):
    """The purchases made after a day, before that becomes the end."""
    return sip_service.later(db, user.id, sip_id, day)


@router.get("/{sip_id}/installments", response_model=InstallmentPage)
def list_installments(sip_id: SipId, user: CurrentUser, db: DbSession, paging: Paging, upcoming: bool = False):
    return sip_service.installments(db, user.id, sip_id, upcoming, paging)


@router.post("/{sip_id}/installments", response_model=SipOut, status_code=201)
def add_installment(sip_id: SipId, details: AddedDate, user: CurrentUser, db: DbSession):
    """One more purchase, on a day the schedule doesn't have."""
    return sip_service.add_installment(db, user.id, sip_id, details)


@router.patch("/{sip_id}/installments", response_model=SipOut)
def change_installments(sip_id: SipId, details: InstallmentsChange, user: CurrentUser, db: DbSession):
    """Give many purchases the same amount or price, or skip them, in one go."""
    return sip_service.change_installments(db, user.id, sip_id, details)


@router.patch("/{sip_id}/installments/{installment_id}", response_model=SipOut)
def change_installment(
    sip_id: SipId, installment_id: InstallmentId, details: InstallmentChange, user: CurrentUser, db: DbSession
):
    return sip_service.change_installment(db, user.id, sip_id, installment_id, details)

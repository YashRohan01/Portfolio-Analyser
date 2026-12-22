from fastapi import APIRouter, BackgroundTasks

from app.dependencies import CurrentUser, DbSession
from app.schemas.sips import (
    InstallmentChange,
    InstallmentsChange,
    SipChange,
    SipCreate,
    SipDetail,
    SipOut,
    SipPlan,
    SipPreview,
)
from app.services import fund_portfolio_service, sip_service

router = APIRouter(prefix="/sips", tags=["SIPs"])


@router.post("/preview", response_model=SipPreview)
def preview_sip(plan: SipPlan, user: CurrentUser, db: DbSession):
    """Lists every purchase date before anything is saved."""
    return sip_service.preview(db, plan)


@router.post("", response_model=SipDetail, status_code=201)
def create_sip(details: SipCreate, user: CurrentUser, db: DbSession, background: BackgroundTasks):
    background.add_task(fund_portfolio_service.ensure, details.scheme_code)
    return sip_service.create(db, user.id, details)


@router.get("", response_model=list[SipOut])
def list_sips(user: CurrentUser, db: DbSession):
    return sip_service.list_all(db, user.id)


@router.get("/{sip_id}", response_model=SipDetail)
def get_sip(sip_id: int, user: CurrentUser, db: DbSession):
    return sip_service.get(db, user.id, sip_id)


@router.patch("/{sip_id}", response_model=SipDetail)
def change_sip(sip_id: int, details: SipChange, user: CurrentUser, db: DbSession):
    """Change the amount or the end date, pause, resume or stop."""
    return sip_service.change(db, user.id, sip_id, details)


@router.delete("/{sip_id}", status_code=204)
def delete_sip(sip_id: int, user: CurrentUser, db: DbSession, with_transactions: bool = False):
    sip_service.remove(db, user.id, sip_id, with_transactions)


@router.patch("/{sip_id}/installments", response_model=SipDetail)
def change_installments(sip_id: int, details: InstallmentsChange, user: CurrentUser, db: DbSession):
    """Give many purchases the same amount or price, or skip them, in one go."""
    return sip_service.change_installments(db, user.id, sip_id, details)


@router.patch("/{sip_id}/installments/{installment_id}", response_model=SipDetail)
def change_installment(sip_id: int, installment_id: int, details: InstallmentChange, user: CurrentUser, db: DbSession):
    return sip_service.change_installment(db, user.id, sip_id, installment_id, details)

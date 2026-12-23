from fastapi import APIRouter

from app.dependencies import CurrentUser, DbSession
from app.routers.public_ids import PublicIdRoute
from app.schemas.ids import LoanId
from app.schemas.loans import LoanChange, LoanIn, LoanOut, OwedIn
from app.services import loan_service

router = APIRouter(prefix="/loans", tags=["Loans"], route_class=PublicIdRoute)


@router.get("", response_model=list[LoanOut])
def list_loans(user: CurrentUser, db: DbSession):
    return loan_service.list_all(db, user.id)


@router.post("", status_code=204)
def add_loan(details: LoanIn, user: CurrentUser, db: DbSession):
    loan_service.add(db, user.id, details)


@router.put("/{loan_id}", status_code=204)
def change_loan(loan_id: LoanId, details: LoanChange, user: CurrentUser, db: DbSession):
    loan_service.change(db, user.id, loan_id, details)


@router.put("/{loan_id}/owed", status_code=204)
def update_owed(loan_id: LoanId, details: OwedIn, user: CurrentUser, db: DbSession):
    """What is owed from a day on. Earlier amounts stay, so the wealth graph keeps its past."""
    loan_service.set_owed(db, user.id, loan_id, details)


@router.delete("/{loan_id}", status_code=204)
def delete_loan(loan_id: LoanId, user: CurrentUser, db: DbSession):
    loan_service.delete(db, user.id, loan_id)

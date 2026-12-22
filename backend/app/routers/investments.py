from fastapi import APIRouter

from app.dependencies import CurrentUser, DbSession
from app.schemas.investments import (
    ClosingIn,
    EntryIn,
    InvestmentChange,
    InvestmentCreated,
    InvestmentIn,
    InvestmentOut,
    TypeOut,
    UpcomingOut,
)
from app.services import investment_service

router = APIRouter(prefix="/investments", tags=["Deposits, bonds, metals and accounts"])


@router.get("/types", response_model=list[TypeOut])
def list_types(user: CurrentUser):
    """Every type with the questions its form asks and the official rates it follows."""
    return investment_service.types()


@router.get("/upcoming", response_model=list[UpcomingOut])
def list_upcoming(user: CurrentUser, db: DbSession):
    return investment_service.upcoming(db, user.id)


@router.post("", response_model=InvestmentCreated, status_code=201)
def add_investment(details: InvestmentIn, user: CurrentUser, db: DbSession):
    return InvestmentCreated(id=investment_service.add(db, user.id, details.type, details.values, details.account_id))


@router.get("/{investment_id}", response_model=InvestmentOut)
def get_investment(investment_id: int, user: CurrentUser, db: DbSession):
    return investment_service.detail(db, user.id, investment_id)


@router.put("/{investment_id}", status_code=204)
def change_investment(investment_id: int, details: InvestmentChange, user: CurrentUser, db: DbSession):
    investment_service.change(db, user.id, investment_id, details)


@router.delete("/{investment_id}", status_code=204)
def delete_investment(investment_id: int, user: CurrentUser, db: DbSession):
    investment_service.delete(db, user.id, investment_id)


@router.put("/{investment_id}/closing", status_code=204)
def close_investment(investment_id: int, details: ClosingIn, user: CurrentUser, db: DbSession):
    """It matured or was ended early. Record the day and the money received."""
    investment_service.close(db, user.id, investment_id, details)


@router.delete("/{investment_id}/closing", status_code=204)
def reopen_investment(investment_id: int, user: CurrentUser, db: DbSession):
    investment_service.reopen(db, user.id, investment_id)


@router.post("/{investment_id}/move-to-accounts", response_model=InvestmentCreated, status_code=201)
def move_to_accounts(investment_id: int, user: CurrentUser, db: DbSession):
    """A savings account becomes one of the accounts. Answers with the id of the new account."""
    return InvestmentCreated(id=investment_service.move_to_accounts(db, user.id, investment_id))


@router.post("/{investment_id}/entries", status_code=204)
def add_entry(investment_id: int, details: EntryIn, user: CurrentUser, db: DbSession):
    investment_service.add_entry(db, user.id, investment_id, details)


@router.put("/{investment_id}/entries/{entry_id}", status_code=204)
def change_entry(investment_id: int, entry_id: int, details: EntryIn, user: CurrentUser, db: DbSession):
    investment_service.change_entry(db, user.id, investment_id, entry_id, details)


@router.delete("/{investment_id}/entries/{entry_id}", status_code=204)
def delete_entry(investment_id: int, entry_id: int, user: CurrentUser, db: DbSession):
    investment_service.delete_entry(db, user.id, investment_id, entry_id)

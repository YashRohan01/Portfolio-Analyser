from typing import Literal

from fastapi import APIRouter

from app.dependencies import Choice, CurrentUser, DbSession
from app.routers.public_ids import PublicIdRoute
from app.schemas.holdings import OpenLotOut, SaleOut
from app.schemas.ids import InvestmentEntryId, InvestmentId
from app.schemas.investments import (
    AccountCreated,
    ClosingIn,
    EntryIn,
    EntryOut,
    EstimateOut,
    InterestPage,
    InvestmentChange,
    InvestmentCreated,
    InvestmentIn,
    InvestmentRow,
    InvestmentTotals,
    InvestmentTransactionPage,
    KindOut,
    OverviewOut,
    PayoutOut,
    TypeOut,
)
from app.schemas.narrowing import Narrowed
from app.schemas.pages import Page, Paging, cut
from app.services import investment_overview_service, investment_service, investment_transaction_service
from app.services.lots import sales_page

router = APIRouter(prefix="/investments", tags=["Deposits, bonds, metals and accounts"], route_class=PublicIdRoute)


@router.get("/types", response_model=list[TypeOut])
def list_types(user: CurrentUser):
    """Every type with the questions its form asks and the official rates it follows."""
    return investment_service.types()


@router.get("/kinds", response_model=list[KindOut])
def list_kinds(user: CurrentUser, db: DbSession):
    """The types the user has something of, for the menu."""
    return investment_service.kinds(db, user.id)


@router.get("/overview", response_model=OverviewOut)
def get_overview(user: CurrentUser, db: DbSession, chosen: Choice):
    """All of them together, or only the chosen types, places and state."""
    return investment_overview_service.overview(db, user.id, chosen)


@router.get("", response_model=Page[InvestmentRow])
def list_investments(user: CurrentUser, db: DbSession, paging: Paging, chosen: Choice):
    """One by one, with whatever matures next first."""
    return investment_overview_service.rows(db, user.id, chosen, paging)


@router.post("", response_model=InvestmentCreated, status_code=201)
def add_investment(details: InvestmentIn, user: CurrentUser, db: DbSession):
    return InvestmentCreated(id=investment_service.add(db, user.id, details.type, details.values, details.account_id))


@router.post("/estimate", response_model=EstimateOut)
def estimate_deposit(details: InvestmentIn, user: CurrentUser, db: DbSession):
    """The current and maturity amounts of a deposit that is still being filled in."""
    return investment_service.estimate(details.type, details.values)


@router.get("/transactions", response_model=InvestmentTransactionPage)
def list_transactions(
    user: CurrentUser,
    db: DbSession,
    paging: Paging,
    asked: Narrowed,
    fixed_deposits: bool | None = None,
    direction: Literal["IN", "OUT"] | None = None,
):
    """Money that went into investments or came out of them, of all of them together."""
    return investment_transaction_service.list_page(db, user.id, paging, asked, fixed_deposits, direction)


@router.get("/{investment_id}", response_model=InvestmentTotals)
def get_investment(investment_id: InvestmentId, user: CurrentUser, db: DbSession):
    return investment_service.detail(db, user.id, investment_id)


@router.get("/{investment_id}/entries", response_model=Page[EntryOut])
def list_entries(investment_id: InvestmentId, user: CurrentUser, db: DbSession, paging: Paging):
    return cut(investment_service.detail(db, user.id, investment_id).entries, paging)


@router.get("/{investment_id}/payouts", response_model=Page[PayoutOut])
def list_payouts(investment_id: InvestmentId, user: CurrentUser, db: DbSession, paging: Paging):
    """Interest and income that was paid out."""
    return cut(investment_service.detail(db, user.id, investment_id).payouts, paging)


@router.get("/{investment_id}/credited", response_model=Page[PayoutOut])
def list_credited(investment_id: InvestmentId, user: CurrentUser, db: DbSession, paging: Paging):
    """Interest that was added to the balance."""
    return cut(investment_service.detail(db, user.id, investment_id).credited, paging)


@router.get("/{investment_id}/interest", response_model=InterestPage)
def list_interest(investment_id: InvestmentId, user: CurrentUser, db: DbSession, paging: Paging):
    """How the interest of a bank deposit is worked out, quarter by quarter."""
    return investment_service.interest_steps(db, user.id, investment_id, paging)


@router.get("/{investment_id}/lots", response_model=Page[OpenLotOut])
def list_lots(investment_id: InvestmentId, user: CurrentUser, db: DbSession, paging: Paging):
    return cut(investment_service.detail(db, user.id, investment_id).open_lots, paging)


@router.get("/{investment_id}/sales", response_model=Page[SaleOut])
def list_sales(investment_id: InvestmentId, user: CurrentUser, db: DbSession, paging: Paging):
    return sales_page(investment_service.detail(db, user.id, investment_id).sales, paging)


@router.put("/{investment_id}", status_code=204)
def change_investment(investment_id: InvestmentId, details: InvestmentChange, user: CurrentUser, db: DbSession):
    investment_service.change(db, user.id, investment_id, details)


@router.delete("/{investment_id}", status_code=204)
def delete_investment(investment_id: InvestmentId, user: CurrentUser, db: DbSession):
    investment_service.delete(db, user.id, investment_id)


@router.put("/{investment_id}/closing", status_code=204)
def close_investment(investment_id: InvestmentId, details: ClosingIn, user: CurrentUser, db: DbSession):
    """It matured or was ended early. Record the day and the money received."""
    investment_service.close(db, user.id, investment_id, details)


@router.delete("/{investment_id}/closing", status_code=204)
def reopen_investment(investment_id: InvestmentId, user: CurrentUser, db: DbSession):
    investment_service.reopen(db, user.id, investment_id)


@router.post("/{investment_id}/move-to-accounts", response_model=AccountCreated, status_code=201)
def move_to_accounts(investment_id: InvestmentId, user: CurrentUser, db: DbSession):
    """A savings account becomes one of the accounts. Answers with the id of the new account."""
    return AccountCreated(id=investment_service.move_to_accounts(db, user.id, investment_id))


@router.post("/{investment_id}/entries", status_code=204)
def add_entry(investment_id: InvestmentId, details: EntryIn, user: CurrentUser, db: DbSession):
    investment_service.add_entry(db, user.id, investment_id, details)


@router.put("/{investment_id}/entries/{entry_id}", status_code=204)
def change_entry(
    investment_id: InvestmentId, entry_id: InvestmentEntryId, details: EntryIn, user: CurrentUser, db: DbSession
):
    investment_service.change_entry(db, user.id, investment_id, entry_id, details)


@router.delete("/{investment_id}/entries/{entry_id}", status_code=204)
def delete_entry(investment_id: InvestmentId, entry_id: InvestmentEntryId, user: CurrentUser, db: DbSession):
    investment_service.delete_entry(db, user.id, investment_id, entry_id)

from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, Query

from app.dependencies import CurrentUser, DbSession
from app.routers.public_ids import PublicIdRoute, always_fresh
from app.schemas.ids import SipId, TransactionId
from app.schemas.narrowing import Narrowed
from app.schemas.pages import Paging
from app.schemas.transactions import NavQuote, TransactionCounts, TransactionIn, TransactionOut, TransactionPage
from app.services import (
    fund_portfolio_service,
    fund_service,
    nav_service,
    transaction_count_service,
    transaction_service,
)

router = APIRouter(prefix="/transactions", tags=["Transactions"], route_class=PublicIdRoute)


@router.get("", response_model=TransactionPage)
def list_transactions(
    user: CurrentUser,
    db: DbSession,
    paging: Paging,
    asked: Narrowed,
    scheme_code: int | None = None,
    sip_id: SipId | None = None,
    txn_type: Literal["BUY", "SELL"] | None = None,
    by_sip: Annotated[bool | None, Query(description="Only what a SIP bought, or only what it did not")] = None,
):
    return transaction_service.list_page(db, user.id, paging, asked, scheme_code, sip_id, txn_type, by_sip)


@router.get("/counts", response_model=TransactionCounts)
def count_transactions(user: CurrentUser, db: DbSession, asked: Narrowed):
    """How many of each kind fit the same filters, so a search shows where else something was found."""
    return transaction_count_service.counts(db, user.id, asked)


@router.post("", response_model=TransactionOut, status_code=201)
def add_transaction(details: TransactionIn, user: CurrentUser, db: DbSession, background: BackgroundTasks):
    background.add_task(fund_portfolio_service.ensure, details.scheme_code)
    return transaction_service.add(db, user.id, details)


@router.get("/nav", response_model=NavQuote)
@always_fresh
def quote_nav(user: CurrentUser, db: DbSession, scheme_code: int, on: date):
    """The NAV a transaction on this date would get. The form shows it before saving."""
    fund_service.get(db, scheme_code)
    nav_date, nav = nav_service.nav_for_purchase(scheme_code, on)
    return NavQuote(nav=nav, nav_date=nav_date)


@router.put("/{transaction_id}", response_model=TransactionOut)
def change_transaction(transaction_id: TransactionId, details: TransactionIn, user: CurrentUser, db: DbSession):
    return transaction_service.change(db, user.id, transaction_id, details)


@router.delete("/{transaction_id}", status_code=204)
def delete_transaction(transaction_id: TransactionId, user: CurrentUser, db: DbSession):
    transaction_service.delete(db, user.id, transaction_id)

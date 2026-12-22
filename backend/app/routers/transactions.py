from datetime import date
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Query

from app.dependencies import CurrentUser, DbSession
from app.schemas.transactions import NavQuote, TransactionIn, TransactionOut, TransactionPage
from app.services import fund_portfolio_service, fund_service, nav_service, transaction_service

router = APIRouter(prefix="/transactions", tags=["Transactions"])


@router.get("", response_model=TransactionPage)
def list_transactions(
    user: CurrentUser,
    db: DbSession,
    scheme_code: int | None = None,
    sip_id: int | None = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    return transaction_service.list_page(db, user.id, scheme_code, sip_id, limit, offset)


@router.post("", response_model=TransactionOut, status_code=201)
def add_transaction(details: TransactionIn, user: CurrentUser, db: DbSession, background: BackgroundTasks):
    background.add_task(fund_portfolio_service.ensure, details.scheme_code)
    return transaction_service.add(db, user.id, details)


@router.get("/nav", response_model=NavQuote)
def quote_nav(user: CurrentUser, db: DbSession, scheme_code: int, on: date):
    """The NAV a transaction on this date would get. The form shows it before saving."""
    fund_service.get(db, scheme_code)
    nav_date, nav = nav_service.nav_for_purchase(scheme_code, on)
    return NavQuote(nav=nav, nav_date=nav_date)


@router.put("/{transaction_id}", response_model=TransactionOut)
def change_transaction(transaction_id: int, details: TransactionIn, user: CurrentUser, db: DbSession):
    return transaction_service.change(db, user.id, transaction_id, details)


@router.delete("/{transaction_id}", status_code=204)
def delete_transaction(transaction_id: int, user: CurrentUser, db: DbSession):
    transaction_service.delete(db, user.id, transaction_id)

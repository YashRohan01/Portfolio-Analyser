from datetime import date
from typing import Annotated

from fastapi import APIRouter, Query

from app.clients import yahoo_client
from app.dependencies import CurrentUser, DbSession
from app.schemas.stocks import (
    StockOut,
    StockQuote,
    StockTransactionIn,
    StockTransactionOut,
    StockTransactionPage,
    Symbol,
)
from app.services import stock_service

router = APIRouter(prefix="/stocks", tags=["Stocks and ETFs"])


@router.get("/search", response_model=list[StockOut])
def search_stocks(user: CurrentUser, q: Annotated[str, Query(min_length=2, max_length=60)]):
    """Shares and ETFs on NSE and BSE."""
    return yahoo_client.search(q)


@router.get("/quote", response_model=StockQuote)
def get_quote(user: CurrentUser, db: DbSession, symbol: Annotated[Symbol, Query()], on: date):
    """The closing price on a day. The form fills it in, and the user can change it."""
    return stock_service.quote(db, symbol, on)


@router.get("/transactions", response_model=StockTransactionPage)
def list_transactions(
    user: CurrentUser,
    db: DbSession,
    symbol: Annotated[Symbol | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    return stock_service.list_page(db, user.id, symbol, limit, offset)


@router.post("/transactions", response_model=StockTransactionOut, status_code=201)
def add_transaction(details: StockTransactionIn, user: CurrentUser, db: DbSession):
    return stock_service.add(db, user.id, details)


@router.put("/transactions/{transaction_id}", response_model=StockTransactionOut)
def change_transaction(transaction_id: int, details: StockTransactionIn, user: CurrentUser, db: DbSession):
    return stock_service.change(db, user.id, transaction_id, details)


@router.delete("/transactions/{transaction_id}", status_code=204)
def delete_transaction(transaction_id: int, user: CurrentUser, db: DbSession):
    stock_service.delete(db, user.id, transaction_id)

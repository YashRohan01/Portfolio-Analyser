from dataclasses import asdict
from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Query

from app.clients import yahoo_client
from app.core.errors import InvalidRequest
from app.dependencies import CurrentUser, DbSession
from app.routers.public_ids import PublicIdRoute, always_fresh
from app.schemas.ids import StockTransactionId
from app.schemas.market import (
    HoldingFunds,
    PriceHistory,
    StockDetail,
    StockFundamentals,
    WhatIfAmount,
    WhatIfOut,
    WhatIfYears,
)
from app.schemas.narrowing import Narrowed
from app.schemas.pages import Paging
from app.schemas.price_time import PriceAt, PriceTime, TradingTime
from app.schemas.stocks import (
    OrderTimeIn,
    OrderTimeOut,
    StockOut,
    StockQuote,
    StockTransactionIn,
    StockTransactionOut,
    StockTransactionPage,
    Symbol,
)
from app.services import fund_portfolio_service, order_time_service, stock_detail_service, stock_service

router = APIRouter(prefix="/stocks", tags=["Stocks and ETFs"], route_class=PublicIdRoute)


@router.get("/search", response_model=list[StockOut])
@always_fresh
def search_stocks(user: CurrentUser, db: DbSession, q: Annotated[str, Query(min_length=2, max_length=60)]):
    """Shares and ETFs on NSE and BSE."""
    found = yahoo_client.search(q)
    isins = fund_portfolio_service.isins_of(db, [item.name for item in found if item.kind == "STOCK"])
    return [StockOut(**asdict(item), isin=isins.get(item.name)) for item in found]


@router.get("/quote", response_model=StockQuote)
@always_fresh
def get_quote(
    user: CurrentUser,
    db: DbSession,
    symbol: Annotated[Symbol, Query()],
    on: date,
    price_at: PriceAt = "CLOSE",
    price_time: TradingTime | None = None,
):
    """The price on a day, at the opening, the close or another time. The form fills it in."""
    if price_at == "CUSTOM" and price_time is None:
        raise InvalidRequest("Enter the time of the purchase")
    return stock_service.quote(db, symbol, on, PriceTime(price_at, price_time))


@router.post("/order-time", response_model=OrderTimeOut)
def find_order_time(details: OrderTimeIn, user: CurrentUser, db: DbSession):
    """At what time of the day somebody's orders run, from what they paid on at least three days."""
    return order_time_service.find(db, details)


@router.get("/transactions", response_model=StockTransactionPage)
def list_transactions(
    user: CurrentUser,
    db: DbSession,
    paging: Paging,
    asked: Narrowed,
    symbol: Annotated[Symbol | None, Query()] = None,
    kind: Literal["STOCK", "ETF"] | None = None,
    txn_type: Literal["BUY", "SELL"] | None = None,
):
    return stock_service.list_page(db, user.id, paging, asked, symbol, kind, txn_type)


@router.post("/transactions", response_model=StockTransactionOut, status_code=201)
def add_transaction(details: StockTransactionIn, user: CurrentUser, db: DbSession):
    return stock_service.add(db, user.id, details)


@router.put("/transactions/{transaction_id}", response_model=StockTransactionOut)
def change_transaction(
    transaction_id: StockTransactionId, details: StockTransactionIn, user: CurrentUser, db: DbSession
):
    return stock_service.change(db, user.id, transaction_id, details)


@router.delete("/transactions/{transaction_id}", status_code=204)
def delete_transaction(transaction_id: StockTransactionId, user: CurrentUser, db: DbSession):
    stock_service.delete(db, user.id, transaction_id)


# These come last: a symbol would also match the fixed names above


@router.get("/{symbol}/details", response_model=StockDetail)
def get_stock_details(symbol: Symbol, user: CurrentUser, db: DbSession):
    """The latest price, returns over the usual periods, risk, dividends and splits."""
    return stock_detail_service.detail(db, symbol)


@router.get("/{symbol}/prices", response_model=PriceHistory)
def get_stock_prices(
    symbol: Symbol, user: CurrentUser, db: DbSession, since: date | None = None, until: date | None = None
):
    """Closing prices for a graph."""
    return stock_detail_service.prices(db, symbol, since, until)


@router.get("/{symbol}/what-if", response_model=WhatIfOut)
def get_stock_what_if(
    symbol: Symbol,
    user: CurrentUser,
    db: DbSession,
    amount: WhatIfAmount,
    years: WhatIfYears = 3,
    monthly: bool = True,
):
    return stock_detail_service.what_if(db, symbol, amount, years, monthly)


@router.get("/{symbol}/fundamentals", response_model=StockFundamentals)
def get_stock_fundamentals(symbol: Symbol, user: CurrentUser, db: DbSession):
    """Size, valuation and the results of the last few years."""
    return stock_detail_service.fundamentals(db, symbol)


@router.get("/{symbol}/funds", response_model=HoldingFunds)
def list_funds_with_stock(symbol: Symbol, user: CurrentUser, db: DbSession, paging: Paging):
    """Mutual funds that own this stock."""
    return stock_detail_service.funds(db, symbol, paging)

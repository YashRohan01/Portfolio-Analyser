"""The page of a stock or ETF, whether the user holds it or not."""

import threading
import time
from collections import OrderedDict
from collections.abc import Callable
from datetime import date, timedelta
from decimal import Decimal
from math import prod

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.calculations.price_series import PriceSeries
from app.clients import yahoo_client
from app.clients.fund_data_client import CREDIT, CREDIT_URL
from app.clients.yahoo_client import History, Listing, YearlyResult
from app.core.errors import NotFound, SourceUnavailable
from app.models import FundHoldings, FundPortfolioLinks, FundPortfolios, Mutual_Funds
from app.schemas.market import (
    HoldingFund,
    HoldingFunds,
    PriceHistory,
    PricePoint,
    SplitEvent,
    StockDetail,
    StockFundamentals,
    StockYear,
    WhatIfOut,
)
from app.schemas.pages import PageRequest
from app.schemas.stocks import StockOut
from app.services import fund_portfolio_service, market_service, stock_price_service

KEEP_SECONDS = 3600
KEEP_STOCKS = 40
DIVIDENDS_SHOWN = 8
INDEX = "NIFTY50"


class _Recent[Value]:
    """Remembers the last answers for an hour. Looking at a stock shouldn't fill the database with its prices."""

    def __init__(self, load: Callable[[str], Value]):
        self._load = load
        self._saved: OrderedDict[str, tuple[float, Value]] = OrderedDict()
        self._lock = threading.Lock()

    def get(self, symbol: str) -> Value:
        with self._lock:
            found = self._saved.get(symbol)
        if found and time.monotonic() - found[0] < KEEP_SECONDS:
            return found[1]
        value = self._load(symbol)
        with self._lock:
            self._saved[symbol] = (time.monotonic(), value)
            self._saved.move_to_end(symbol)
            while len(self._saved) > KEEP_STOCKS:
                self._saved.popitem(last=False)
        return value

    def clear(self) -> None:
        with self._lock:
            self._saved.clear()


def _sector(symbol: str) -> str | None:
    """Only the search knows the sector. The page also works without it."""
    try:
        return next((item.sector for item in yahoo_client.search(symbol) if item.symbol == symbol), None)
    except SourceUnavailable:
        return None


_histories: _Recent[History | None] = _Recent(lambda symbol: yahoo_client.history(symbol))
_results: _Recent[list[YearlyResult]] = _Recent(lambda symbol: yahoo_client.yearly_results(symbol))
_sectors: _Recent[str | None] = _Recent(_sector)


def forget() -> None:
    for recent in (_histories, _results, _sectors):
        recent.clear()


def _history(db: Session, symbol: str) -> History:
    try:
        found = _histories.get(symbol)
    except SourceUnavailable:
        found = _stored(db, symbol)
        if found is None:
            raise
    if found is None or not found.closes:
        raise NotFound(f"No NSE or BSE share or ETF called {symbol} was found")
    return found


def _stored(db: Session, symbol: str) -> History | None:
    """Our own copy, which exists for stocks that somebody has traded."""
    stock = stock_price_service.find(db, symbol)
    if stock is None:
        return None
    saved = stock_price_service.load(db, [stock.id])[stock.id]
    listing = Listing(stock.symbol, stock.name, stock.exchange, stock.kind, stock.sector)
    closes = dict(zip(saved.prices.dates, saved.prices.prices, strict=True))
    return History(listing, closes, saved.splits, saved.dividends)


def detail(db: Session, symbol: str) -> StockDetail:
    history = _history(db, symbol)
    prices = PriceSeries(history.closes.items())
    listing = history.listing
    last_year = [value for day, value in history.dividends.items() if day > prices.last_date - timedelta(days=365)]
    return StockDetail(
        stock=StockOut(
            symbol=symbol,
            name=listing.name,
            exchange=listing.exchange,
            kind=listing.kind,
            sector=listing.sector or (_sectors.get(symbol) if listing.kind == "STOCK" else None),
        ),
        dividend_yield=float(sum(last_year) / prices.prices[-1]) if last_year else None,
        dividends=[
            PricePoint(date=day, price=float(value))
            for day, value in sorted(history.dividends.items(), reverse=True)[:DIVIDENDS_SHOWN]
        ],
        splits=[SplitEvent(on=day, ratio=ratio) for day, ratio in sorted(history.splits.items(), reverse=True)],
        **market_service.figures(prices, INDEX),
    )


def prices(db: Session, symbol: str, since: date | None, until: date | None) -> PriceHistory:
    return market_service.price_history(PriceSeries(_history(db, symbol).closes.items()), since, until)


def what_if(db: Session, symbol: str, amount: Decimal, years: int, monthly: bool) -> WhatIfOut:
    return market_service.what_if(PriceSeries(_history(db, symbol).closes.items()), amount, years, monthly)


def _ratio(part: float | None, whole: float | None) -> float | None:
    """Empty when the company lost money or owes more than it owns, because the ratio then says nothing."""
    return part / whole if part is not None and whole is not None and whole > 0 else None


def fundamentals(db: Session, symbol: str) -> StockFundamentals:
    history = _history(db, symbol)
    years = _results.get(symbol)
    result = StockFundamentals(
        years=[
            StockYear(ends=year.ends, **{key: year.figures.get(key) for key in ("revenue", "profit", "equity", "debt")})
            for year in years
        ]
    )
    if not years:
        return result
    newest = years[-1]
    profit, equity, shares = (newest.figures.get(key) for key in ("profit", "equity", "shares"))
    result.return_on_equity = _ratio(profit, equity)
    result.debt_to_equity = _ratio(newest.figures.get("debt"), equity)
    if shares:
        # A bonus or split since then changed the number of shares, and the price with it
        shares *= float(prod(ratio for day, ratio in history.splits.items() if day > newest.ends))
        result.market_cap = shares * float(history.closes[max(history.closes)])
        result.earnings_per_share = profit / shares if profit is not None else None
        result.price_to_earnings = _ratio(result.market_cap, profit)
        result.price_to_book = _ratio(result.market_cap, equity)
    return result


def _company_key(name):
    """Fund houses write "Tata Consultancy Services Ltd." and Yahoo writes "... Limited"."""
    return func.regexp_replace(func.lower(name), r"\m(limited|ltd|the|and)\M|[^a-z0-9]", "", "g")


def funds(db: Session, symbol: str, paging: PageRequest) -> HoldingFunds:
    """Mutual funds that own this stock, those with the largest share of their money in it first."""
    name = _history(db, symbol).listing.name
    isins = select(FundHoldings.isin).where(
        _company_key(FundHoldings.name) == _company_key(name),
        FundHoldings.isin.is_not(None),
        FundHoldings.asset.in_(fund_portfolio_service.SHARES),
    )
    # Every plan has its own code. Direct growth is the one to show.
    full_name = func.concat(Mutual_Funds.scheme_name, " ", Mutual_Funds.variant)
    shown_plan = (
        select(FundPortfolioLinks.scheme_code)
        .join(Mutual_Funds, Mutual_Funds.scheme_code == FundPortfolioLinks.scheme_code)
        .where(FundPortfolioLinks.portfolio_id == FundPortfolios.id)
        .order_by(full_name.ilike("%direct%").desc(), full_name.ilike("%growth%").desc(), Mutual_Funds.scheme_code)
        .limit(1)
        .scalar_subquery()
    )
    weight = func.sum(FundHoldings.weight)
    owners = (
        select(shown_plan.label("code"), FundPortfolios.name, weight.label("weight"), FundPortfolios.month)
        .join(FundHoldings, FundHoldings.portfolio_id == FundPortfolios.id)
        .where(FundHoldings.isin.in_(isins))
        .group_by(FundPortfolios.id)
        .having(weight > 0)
        .subquery()
    )
    known = select(owners).where(owners.c.code.is_not(None))
    rows = db.execute(known.order_by(owners.c.weight.desc(), owners.c.name).limit(paging.limit).offset(paging.offset))
    return HoldingFunds(
        total=db.scalar(select(func.count()).select_from(known.subquery())),
        items=[HoldingFund(scheme_code=row.code, name=row.name, weight=row.weight, month=row.month) for row in rows],
        funds_checked=fund_portfolio_service.progress(db),
        credit=CREDIT,
        credit_url=CREDIT_URL,
    )

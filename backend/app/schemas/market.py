"""Everything a fund, stock or ETF can be looked up for, held or not."""

from datetime import date
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import Query
from pydantic import BaseModel, ConfigDict

from app.schemas.mutual_funds import FundOut
from app.schemas.numbers import Price, Ratio, Rupees
from app.schemas.pages import Page
from app.schemas.stocks import StockOut


class PricePoint(BaseModel):
    date: date
    price: float


class PriceHistory(BaseModel):
    """The prices of a period for a graph, thinned out, with what happened in it."""

    points: list[PricePoint]
    change: float | None = None
    yearly: float | None = None


class ChangeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    period: Literal["1D", "1M", "3M", "6M", "1Y", "3Y", "5Y", "10Y", "ALL"]
    since: date
    ratio: float
    yearly: float | None


class RatiosOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    months: int
    volatility: float
    sharpe: float | None
    sortino: float | None
    deepest_fall: float
    beta: float | None
    alpha: float | None


class MarketDetail(BaseModel):
    price: Price | None
    price_date: date | None
    changes: list[ChangeOut]
    year_high: Price | None
    year_low: Price | None
    risk: RatiosOut | None
    compared_with: str | None  # the index behind alpha and beta
    index_changes: list[ChangeOut]


class FundDetail(MarketDetail):
    fund: FundOut


class FundFacts(BaseModel):
    """Empty where no open source has the figure."""

    size_crore: float | None = None
    size_period: str | None = None
    minimum: int | None = None
    launched: date | None = None
    expense_ratio: float | None = None  # percent a year, for this plan


class RelatedFund(BaseModel):
    scheme_code: int
    scheme_name: str
    latest_nav: Price | None
    size_crore: float | None
    expense_ratio: float | None


class SplitEvent(BaseModel):
    on: date
    ratio: Ratio


class StockYear(BaseModel):
    """One financial year, in rupees."""

    ends: date
    revenue: float | None
    profit: float | None
    equity: float | None
    debt: float | None


class StockDetail(MarketDetail):
    stock: StockOut
    dividend_yield: float | None  # dividends of the last year / today's price
    dividends: list[PricePoint]  # the newest ones, in rupees per share
    splits: list[SplitEvent]


class StockFundamentals(BaseModel):
    market_cap: float | None = None
    price_to_earnings: float | None = None
    price_to_book: float | None = None
    return_on_equity: float | None = None
    debt_to_equity: float | None = None
    earnings_per_share: float | None = None
    years: list[StockYear] = []


class HoldingFund(BaseModel):
    """A fund that owns the stock."""

    scheme_code: int
    name: str
    weight: float  # percent of the fund
    month: str


class HoldingFunds(Page[HoldingFund]):
    funds_checked: int
    credit: str
    credit_url: str


class WhatIfOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    invested: Rupees
    value: Rupees
    since: date
    yearly: float | None


WhatIfAmount = Annotated[Decimal, Query(ge=1, le=1_000_000_000, decimal_places=2)]
WhatIfYears = Annotated[int, Query(ge=1, le=30)]

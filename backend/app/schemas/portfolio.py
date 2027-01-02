from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict

from app.schemas.ids import Ref
from app.schemas.numbers import Price, Ratio, Rupees, Units
from app.schemas.pages import Page


class TotalsOut(BaseModel):
    invested: Rupees  # cost of what is still held
    value: Rupees
    unrealised_gain: Rupees
    realised_gain: Rupees
    income: Rupees
    total_gain: Rupees
    gain_ratio: Ratio | None  # total gain / all money ever put in
    yearly_return: float | None  # XIRR


class SummaryOut(BaseModel):
    total: TotalsOut
    by_asset_type: dict[str, TotalsOut]
    holding_count: int


class TradedOut(BaseModel):
    """All that was ever bought and sold. What it is worth plus `sold` less `bought` is the whole gain."""

    model_config = ConfigDict(from_attributes=True)

    units_bought: Units
    bought: Rupees  # without the stamp duty, like the invested amount
    units_sold: Units
    sold: Rupees


class HoldingOut(BaseModel):
    asset_type: str
    ref: Ref
    name: str
    category: str | None
    issuer: str | None  # the fund house, bank or company
    units: Units | None
    price: Price | None
    price_date: date | None
    invested: Rupees
    value: Rupees
    realised_gain: Rupees
    income: Rupees
    total_gain: Rupees
    gain_ratio: Ratio | None
    yearly_return: float | None
    share: Ratio | None
    is_open: bool
    traded: TradedOut | None = None  # only for funds
    trend: list[float] = []  # the gain on what was held, over the last year. Only in lists


class HoldingPage(Page[HoldingOut]):
    held: int  # before searching and filtering
    categories: list[str]


class UpcomingOut(BaseModel):
    """Money that is about to move: a SIP purchase, an instalment, interest or a maturity."""

    what: Literal["SIP", "INSTALMENT", "INTEREST", "MATURITY"]
    ref: Ref  # the SIP or the investment
    name: str
    detail: str  # how often, or the type of investment
    on: date
    amount: Rupees | None
    is_estimate: bool = False  # a SIP that buys a fixed quantity, at the latest price


class UpcomingPage(Page[UpcomingOut]):
    soon: int  # payments and maturities in the next few days
    overdue: int  # matured, but nothing was recorded since


class SliceOut(BaseModel):
    name: str
    value: Rupees
    share: Ratio


class AllocationOut(BaseModel):
    """Every way to split the current value, so switching between them needs no new request."""

    asset_type: list[SliceOut]
    category: list[SliceOut]
    issuer: list[SliceOut]
    holding: list[SliceOut]


# Graph points are plain numbers, because they are drawn, not added up.


class TimelinePoint(BaseModel):
    date: date
    invested: float
    value: float
    benchmarks: dict[str, float]


class BenchmarkOut(BaseModel):
    key: str
    name: str
    available: bool  # false when no fund tracking the index is old enough
    value: Rupees | None = None
    yearly_return: float | None = None


class PeriodOut(BaseModel):
    """What happened between the first and the last day of the graph."""

    start: date
    end: date
    start_value: Rupees
    end_value: Rupees
    added: Rupees  # money put in, less money taken out
    gain: Rupees
    gain_ratio: Ratio | None  # gain / (what it was worth at the start + money put in)


class TimelineOut(BaseModel):
    points: list[TimelinePoint]
    benchmarks: list[BenchmarkOut]
    period: PeriodOut | None = None


class LinePoint(BaseModel):
    date: date
    value: float | None


class HoldingLine(BaseModel):
    name: str
    ref: Ref | None
    asset_type: str | None
    points: list[LinePoint]


class ComparedPoint(LinePoint):
    gain: float | None  # what is held is worth this much more than it cost, as a part of the cost


class ComparedHolding(BaseModel):
    """One of several holdings in the same graph."""

    name: str
    ref: Ref
    asset_type: str
    points: list[ComparedPoint]
    period: PeriodOut | None  # empty when it was first bought after the period


class BenchmarkInfo(BaseModel):
    key: str
    name: str

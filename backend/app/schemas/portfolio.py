from datetime import date

from pydantic import BaseModel

from app.schemas.numbers import Price, Ratio, Rupees, Units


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


class HoldingOut(BaseModel):
    asset_type: str
    ref: str
    name: str
    category: str | None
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


class SliceOut(BaseModel):
    name: str
    value: Rupees
    share: Ratio


class AllocationOut(BaseModel):
    slices: list[SliceOut]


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


class TimelineOut(BaseModel):
    points: list[TimelinePoint]
    benchmarks: list[BenchmarkOut]


class LinePoint(BaseModel):
    date: date
    value: float | None


class HoldingLine(BaseModel):
    name: str
    ref: str | None
    asset_type: str | None
    points: list[LinePoint]


class BenchmarkInfo(BaseModel):
    key: str
    name: str

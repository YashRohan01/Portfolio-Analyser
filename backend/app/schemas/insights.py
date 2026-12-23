from typing import Literal

from pydantic import BaseModel

from app.schemas.ids import Ref
from app.schemas.portfolio import SliceOut


class MarketCapOut(BaseModel):
    """How the shares inside the funds split by company size. Together they make 1."""

    large: float
    mid: float
    small: float
    other: float


class OverlapOut(BaseModel):
    first: str
    second: str
    share: float


class RiskOut(BaseModel):
    volatility: float
    deepest_fall: float
    level: Literal["LOW", "MODERATE", "HIGH", "VERY_HIGH"]


class LaggingFund(BaseModel):
    ref: Ref
    name: str
    yearly_return: float
    benchmark: str
    benchmark_return: float


class HealthPart(BaseModel):
    name: str
    score: int
    detail: str


class HealthOut(BaseModel):
    score: int
    parts: list[HealthPart]


class InsightsOut(BaseModel):
    """Everything here comes from the user's own investments. A figure is null when it can't be worked out."""

    funds: int
    funds_known: int  # funds whose holdings are stored
    month: str | None  # the oldest month among those holdings
    company_count: int
    effective_companies: float | None
    companies: list[SliceOut]
    sectors: list[SliceOut]
    market_cap: MarketCapOut | None
    overlap: OverlapOut | None
    risk: RiskOut | None
    compared_funds: int
    lagging: list[LaggingFund]
    health: HealthOut | None

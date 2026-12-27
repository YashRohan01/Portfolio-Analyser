from pydantic import BaseModel

from app.schemas.analysis import AnalysisOut
from app.schemas.ids import Ref
from app.schemas.insights import InsightsOut, OverlapOut
from app.schemas.numbers import Rupees


class FundCheckOut(BaseModel):
    """One fund beside the same money in an index of similar companies. Without a fair comparison the rest is null."""

    ref: Ref
    name: str
    value: Rupees
    is_new: bool  # held for less than a year, which says too little
    yearly_return: float | None
    benchmark: str | None
    benchmark_return: float | None


class FundAnalysisOut(BaseModel):
    """The mutual funds of the user, without anything else they own."""

    inside: AnalysisOut
    insights: InsightsOut
    funds: list[FundCheckOut]  # largest first
    overlaps: list[OverlapOut]  # the pairs with the most in common


class FundCostOut(BaseModel):
    ref: Ref
    expense_ratio: float  # percent a year


class FundCostsOut(BaseModel):
    """The total counts only the funds whose expense ratio is known."""

    funds: list[FundCostOut]
    fund_count: int
    yearly_cost: Rupees | None
    expense_ratio: float | None  # percent a year, weighted by the money in each fund

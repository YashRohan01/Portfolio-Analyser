from pydantic import BaseModel

from app.schemas.analysis import AnalysisOut
from app.schemas.ids import Ref
from app.schemas.insights import InsightsOut, OverlapOut
from app.schemas.numbers import Ratio, Rupees


class FundCheckOut(BaseModel):
    """How one fund is doing."""

    ref: Ref
    name: str
    invested: Rupees  # cost of what is still held
    value: Rupees
    day_change: Rupees | None  # from the NAV before the latest one, on what was already held then
    day_change_ratio: Ratio | None
    yearly_return: float | None  # XIRR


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

from datetime import date

from pydantic import BaseModel

from app.schemas.ids import Ref
from app.schemas.numbers import Price, Ratio, Rupees, Units


class OpenLotOut(BaseModel):
    """One purchase that is still held, fully or partly."""

    transaction_id: Ref
    bought_on: date
    held_days: int
    units_bought: Units
    units_left: Units
    buy_price: Price
    value: Rupees
    gain: Rupees
    gain_per_unit: Price
    share_of_gain: Ratio | None  # empty when the holding is at a loss overall
    yearly_return: float | None


class SalePartOut(BaseModel):
    """The units of a sale that came from one purchase."""

    bought_on: date
    held_days: int
    units: Units
    buy_price: Price
    sell_price: Price
    gain: Rupees
    gain_per_unit: Price
    yearly_return: float | None


class SaleOut(BaseModel):
    """On a page of sales, `parts` holds only the rows of that page."""

    transaction_id: Ref
    sold_on: date
    units: Units
    amount: Rupees
    gain: Rupees
    parts: list[SalePartOut]


class FundHoldingTotals(BaseModel):
    scheme_code: int
    scheme_name: str | None
    units: Units
    invested: Rupees
    average_cost: Price
    price: Price
    price_date: date | None
    value: Rupees
    unrealised_gain: Rupees
    realised_gain: Rupees


class FundHoldingOut(FundHoldingTotals):
    """With every purchase and sale. These are only sent in pages."""

    open_lots: list[OpenLotOut]
    sales: list[SaleOut]


class HoldingContents(BaseModel):
    """What there is of one fund, stock or ETF. All of it goes when the holding is deleted."""

    purchases: int
    sales: int
    sips: int

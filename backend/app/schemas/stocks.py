from datetime import date, time
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

from app.schemas.holdings import OpenLotOut, SaleOut
from app.schemas.ids import AccountId, SipId, StockTransactionId
from app.schemas.numbers import Price, Rupees, Units
from app.schemas.price_time import PriceAt
from app.schemas.transactions import not_in_future

# As Yahoo writes them: RELIANCE.NS, M&M.NS, BAJAJ-AUTO.NS, RELIANCE.BO
Symbol = Annotated[
    str,
    StringConstraints(strip_whitespace=True, to_upper=True, max_length=40, pattern=r"^[A-Za-z0-9&_-]+\.(?i:NS|BO)$"),
]


class StockOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    symbol: str
    name: str
    exchange: str
    kind: str
    sector: str | None
    isin: str | None = None  # only known for companies that a stored fund holds


class StockQuote(BaseModel):
    """The price on a day, in the shares of that day, so it matches a contract note."""

    price: Price
    price_date: date
    price_at: PriceAt  # differs from what was asked if Yahoo has no price for that time


class PastOrder(BaseModel):
    on: date
    price: Decimal = Field(gt=0, max_digits=16, decimal_places=6)

    _date = field_validator("on")(not_in_future)


class OrderTimeIn(BaseModel):
    """What somebody paid on at least three days, to find out when their orders run."""

    symbol: Symbol
    orders: list[PastOrder] = Field(min_length=3, max_length=100)
    # Leave out days without prices instead of refusing them
    skip_unknown: bool = False

    @field_validator("orders")
    @classmethod
    def one_per_day(cls, orders: list[PastOrder]) -> list[PastOrder]:
        if len({item.on for item in orders}) < len(orders):
            raise ValueError("Pick a different day for each order")
        return orders


class TimeWindow(BaseModel):
    """The orders fit anywhere from `since` to `until`, and best at `time`."""

    time: time
    since: time
    until: time
    fits: int  # how many of the orders do


class PastOrderOut(BaseModel):
    """`was_reached` is false if the price was never paid on that day."""

    on: date
    price: Price
    low: Price
    high: Price
    was_reached: bool


class OrderTimeOut(BaseModel):
    times: list[TimeWindow]  # the best first, empty if no time fits
    orders: list[PastOrderOut]  # those that could be compared


class StockTransactionIn(BaseModel):
    symbol: Symbol
    txn_type: Literal["BUY", "SELL"]
    trade_date: date
    quantity: int = Field(gt=0, le=1_000_000_000)
    price: Decimal = Field(gt=0, max_digits=15, decimal_places=4)
    charges: Decimal = Field(default=Decimal(0), ge=0, max_digits=15, decimal_places=2)

    account_id: AccountId | None = None  # paid from, or into for a sale

    _date = field_validator("trade_date")(not_in_future)

    @model_validator(mode="after")
    def charges_fit_the_trade(self):
        if self.txn_type == "SELL" and self.charges >= self.quantity * self.price:
            raise ValueError("The charges can't be more than the sale")
        return self


class StockTransactionOut(BaseModel):
    id: StockTransactionId
    symbol: str
    name: str
    txn_type: str
    trade_date: date
    quantity: int
    price: Price
    charges: Rupees
    amount: Rupees  # paid or received, after charges
    account_id: AccountId | None
    sip_id: SipId | None


class StockTransactionPage(BaseModel):
    total: int
    items: list[StockTransactionOut]


class DividendOut(BaseModel):
    on: date
    per_share: Price
    shares: Units
    amount: Rupees


class StockHoldingTotals(BaseModel):
    """Counts and prices are in today's shares, after every split and bonus."""

    symbol: str
    name: str
    exchange: str
    kind: str
    units: Units
    invested: Rupees
    average_cost: Price
    price: Price
    price_date: date | None
    value: Rupees
    unrealised_gain: Rupees
    realised_gain: Rupees
    dividend_total: Rupees


class StockHoldingOut(StockHoldingTotals):
    """With every row behind the totals. These are only sent in pages."""

    dividends: list[DividendOut]
    open_lots: list[OpenLotOut]
    sales: list[SaleOut]

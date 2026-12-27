"""Purchases and sales of one fund, stock or ETF: those of a list, and the sales that come with a new SIP."""

from datetime import date
from datetime import date as Date
from decimal import Decimal
from typing import Annotated, ClassVar, Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from app.schemas.ids import AccountId, VoiceRequestId
from app.schemas.numbers import Price, Rupees, Units
from app.schemas.price_time import PriceAt, TradingTime
from app.schemas.schedule import EARLIEST
from app.schemas.stocks import Symbol
from app.schemas.transactions import not_in_future

OwnAmount = Annotated[Decimal, Field(gt=0, max_digits=15, decimal_places=2)]
OwnNumber = Annotated[Decimal, Field(gt=0, max_digits=18, decimal_places=6)]


class SaleIn(BaseModel):
    """The amount, the units or all of it. Amount and units together match a statement."""

    date: Date = Field(ge=EARLIEST)
    amount: OwnAmount | None = None
    units: OwnNumber | None = None
    everything: bool = False  # all that is held on that day
    nav: Annotated[Decimal, Field(gt=0, max_digits=16, decimal_places=6)] | None = None  # a price of your own

    _date = field_validator("date")(not_in_future)

    @model_validator(mode="after")
    def has_a_size(self):
        if self.everything:
            self.amount = self.units = None
        elif self.amount is None and self.units is None:
            raise ValueError("Enter the amount or the units you sold")
        return self


class TradeIn(SaleIn):
    kind: Literal["BUY", "SELL"]

    @model_validator(mode="after")
    def only_sales_are_of_everything(self):
        if self.kind == "BUY" and self.everything:
            raise ValueError("Enter the amount or the units you bought")
        return self


class TradesIn(BaseModel):
    """Several trades of one thing, saved together."""

    entry_load: ClassVar[None] = None  # only a SIP has one

    scheme_code: int | None = None
    symbol: Symbol | None = None
    price_at: PriceAt = "CLOSE"
    price_time: TradingTime | None = None
    trades: list[TradeIn] = Field(min_length=1, max_length=100)
    account_id: AccountId | None = None  # purchases are paid from it, and sales go into it
    voice_request_id: VoiceRequestId | None = None

    @model_validator(mode="after")
    def of_one_thing(self):
        if (self.scheme_code is None) == (self.symbol is None):
            raise ValueError("Pick one fund, stock or ETF")
        if self.symbol is None:
            self.price_at = "CLOSE"
        if self.price_at != "CUSTOM":
            self.price_time = None
        elif self.price_time is None:
            raise ValueError("Enter the time of the purchase")
        return self


class TradeFigures(BaseModel):
    """What one trade comes to. Empty while its price isn't known."""

    nav: Price | None = None
    nav_date: date | None = None
    amount: Rupees | None = None
    units: Units | None = None
    note: str | None = None


class TradeTotals(BaseModel):
    """What the user will have once all of it is saved."""

    invested: Rupees  # in what is still held
    units: Units
    sold: Rupees  # received from the sales
    with_earlier: bool  # also counts what the user already had of it
    trades: list[TradeFigures]  # in the order they were sent. For a SIP only its sales.
    problem: str | None = None  # why it can't be saved like this

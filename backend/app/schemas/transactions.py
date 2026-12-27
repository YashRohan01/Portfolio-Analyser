from datetime import date
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.ids import AccountId, SipId, TransactionId
from app.schemas.numbers import Price, Rupees, Units
from app.utils.dates import today


def not_in_future(value: date) -> date:
    if value > today():
        raise ValueError("The date can't be in the future")
    return value


class TransactionIn(BaseModel):
    """Used for adding and for editing.

    A buy needs the amount. A sale needs the amount or the units. Give both to match a statement,
    where rounding and cut-off times make the units differ slightly from what was invested / NAV.
    """

    scheme_code: int
    txn_type: Literal["BUY", "SELL"]
    txn_date: date
    amount: Decimal | None = Field(default=None, gt=0, max_digits=15, decimal_places=2)
    # What was left of the amount of a buy after stamp duty. Worked out if it is left out.
    invested: Decimal | None = Field(default=None, gt=0, max_digits=15, decimal_places=2)
    units: Decimal | None = Field(default=None, gt=0, max_digits=18, decimal_places=6)
    # A price of your own, used instead of the published NAV
    nav: Decimal | None = Field(default=None, gt=0, max_digits=16, decimal_places=6)

    account_id: AccountId | None = None  # paid from, or into for a sale

    _date = field_validator("txn_date")(not_in_future)

    @model_validator(mode="after")
    def needs_amount_or_units(self):
        if self.txn_type == "BUY" and self.amount is None:
            raise ValueError("Enter the amount you invested")
        if self.amount is None and self.units is None:
            raise ValueError("Enter the amount or the units you sold")
        return self

    @model_validator(mode="after")
    def invested_fits(self):
        if self.txn_type == "SELL":
            self.invested = None
        elif self.invested is not None and self.invested > self.amount:
            raise ValueError("The amount invested can't be more than the amount you paid")
        return self


class TransactionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: TransactionId
    scheme_code: int
    scheme_name: str | None
    sip_id: SipId | None
    txn_type: str
    txn_date: date
    nav_date: date | None
    amount: Rupees  # paid, or received
    invested: Rupees  # without the stamp duty
    nav: Price
    nav_is_custom: bool
    units: Units
    account_id: AccountId | None


class TransactionPage(BaseModel):
    total: int
    items: list[TransactionOut]


class TransactionCounts(BaseModel):
    bank: int
    funds: int
    stocks: int
    etfs: int
    fixed_deposits: int
    other_assets: int


class NavQuote(BaseModel):
    nav: Price
    nav_date: date

from datetime import date
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.holdings import OpenLotOut, SaleOut
from app.schemas.ids import AccountId, InvestmentEntryId, InvestmentId
from app.schemas.numbers import Price, Ratio, Rupees, Units
from app.schemas.pages import Page
from app.schemas.portfolio import TotalsOut, UpcomingOut
from app.schemas.transactions import not_in_future

Kind = Literal["DEPOSIT", "WITHDRAW", "BUY", "SELL", "VALUE", "RATE", "INCOME"]


class OptionOut(BaseModel):
    value: str
    label: str


class FieldOut(BaseModel):
    name: str
    label: str
    kind: str
    required: bool
    hint: str | None
    example: str | None
    options: list[OptionOut]
    default: str | None
    opening: bool  # asked only when adding, because it becomes the first entry


class RatePoint(BaseModel):
    since: date
    rate: Price


class TypeOut(BaseModel):
    key: str
    name: str
    short: str  # for the menu and headings
    group: str
    method: str
    about: str
    unit: str | None
    entry_kinds: list[str]
    labels: list[str]
    fields: list[FieldOut]
    rates: list[RatePoint]
    retired: bool  # what is there stays, but no new ones


class KindOut(BaseModel):
    """A type the user has something of."""

    key: str
    name: str  # the short one
    count: int


class InvestmentIn(BaseModel):
    """The answers to a type's questions, by field name. Empty ones may be left out."""

    type: str
    values: dict[str, str | None] = Field(max_length=40)
    account_id: AccountId | None = None  # paid from


class InvestmentChange(BaseModel):
    values: dict[str, str | None] = Field(max_length=40)
    account_id: AccountId | None = None  # stays as it is when left out


class InvestmentCreated(BaseModel):
    id: InvestmentId


class AccountCreated(BaseModel):
    id: AccountId


class EstimateOut(BaseModel):
    """What a deposit comes to before it is saved, by the general rule and next to the user's own figures."""

    on: date  # the day of the current amount
    current_amount: Rupees  # fits a maturity amount the user gave
    maturity_amount: Rupees  # fits a current amount the user gave
    calculated_current: Rupees  # by the rule alone
    calculated_maturity: Rupees
    current_differs: bool  # the user's own figure is so different that it may be a mistake
    maturity_differs: bool
    rules: str


class InterestStep(BaseModel):
    """One quarter of a deposit, or the days left after the last one."""

    model_config = ConfigDict(from_attributes=True)

    begin: date
    end: date
    days: int
    opening: Rupees
    added: Rupees
    interest: Rupees
    closing: Rupees


class InterestPage(Page[InterestStep]):
    rules: str


class ClosingIn(BaseModel):
    closed_on: date
    amount: Decimal = Field(ge=0, max_digits=15, decimal_places=2)
    account_id: AccountId | None = None  # paid into, when it isn't the one it was paid from

    _date = field_validator("closed_on")(not_in_future)


class EntryIn(BaseModel):
    kind: Kind
    entry_date: date
    amount: Decimal | None = Field(default=None, gt=0, max_digits=15, decimal_places=2)
    quantity: Decimal | None = Field(default=None, gt=0, max_digits=18, decimal_places=6)
    price: Decimal | None = Field(default=None, gt=0, max_digits=18, decimal_places=6)
    charges: Decimal = Field(default=Decimal(0), ge=0, max_digits=15, decimal_places=2)
    rate: Decimal | None = Field(default=None, ge=0, le=100, max_digits=7, decimal_places=4)
    label: str | None = Field(default=None, max_length=60)
    monthly: bool = False
    until: date | None = None
    account_id: AccountId | None = None  # when it isn't the investment's

    _date = field_validator("entry_date")(not_in_future)

    @model_validator(mode="after")
    def complete(self):
        if self.kind in ("BUY", "SELL"):
            if self.quantity is None or self.price is None:
                raise ValueError("Enter the quantity and the price")
            if self.kind == "SELL" and self.charges >= self.quantity * self.price:
                raise ValueError("The charges can't be more than the sale")
        elif self.kind == "RATE":
            if self.rate is None:
                raise ValueError("Enter the interest rate")
        elif self.amount is None and not (self.kind == "VALUE" and self.price is not None):
            raise ValueError("Enter the amount")
        if self.monthly and self.kind not in ("DEPOSIT", "INCOME"):
            raise ValueError("Only money put in or received can repeat every month")
        if self.until is not None and (not self.monthly or self.until < self.entry_date):
            raise ValueError("The last month can't be before the first")
        return self


class EntryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: InvestmentEntryId
    kind: str
    entry_date: date
    amount: Rupees | None
    quantity: Units | None
    price: Price | None
    charges: Rupees
    rate: Price | None
    label: str | None
    monthly: bool
    until: date | None
    account_id: AccountId | None


class PayoutOut(BaseModel):
    on: date
    amount: Rupees


class InvestmentTotals(BaseModel):
    id: InvestmentId
    type: str
    type_name: str
    group: str
    method: str
    unit: str | None
    name: str
    institution: str | None
    start_date: date | None
    maturity_date: date | None
    closed_on: date | None
    closed_amount: Rupees | None
    account_id: AccountId | None
    closed_account_id: AccountId | None
    moved_to_id: AccountId | None  # the account a savings account was moved to
    values: dict[str, str | None]  # fills in the form for editing
    invested: Rupees
    value: Rupees
    unrealised_gain: Rupees
    realised_gain: Rupees
    income: Rupees
    total_gain: Rupees
    gain_ratio: Ratio | None
    yearly_return: float | None
    rate: Price | None
    maturity_value: Rupees | None
    units: Units | None
    average_cost: Price | None
    price: Price | None
    price_date: date | None
    price_is_estimate: bool


class InvestmentRow(InvestmentTotals):
    """One of several of the same type, with what is worth comparing between them."""

    paid_this_year: Rupees  # since 1 April
    earned_this_year: Rupees
    instalment: Rupees | None  # of a recurring deposit
    next_instalment: date | None
    next_payout: PayoutOut | None
    valued_on: date | None  # the last time the user said what it is worth


class InvestmentOut(InvestmentTotals):
    """With every row behind the totals. These are only sent in pages."""

    payouts: list[PayoutOut]
    credited: list[PayoutOut]
    entries: list[EntryOut]
    open_lots: list[OpenLotOut]
    sales: list[SaleOut]


class KindTotals(BaseModel):
    """Everything of one type together."""

    key: str
    name: str
    count: int  # still running
    invested: Rupees
    value: Rupees
    total_gain: Rupees
    gain_ratio: Ratio | None
    share: Ratio | None


class ContributionOut(BaseModel):
    """What was paid in by one side, such as the employer."""

    name: str
    amount: Rupees


class OverviewOut(BaseModel):
    """The chosen investments together. `places` and `closed` are of all of them, for choosing between."""

    totals: TotalsOut
    count: int  # still running
    closed: int
    places: list[str]
    kinds: list[KindTotals]

    year_start: date  # 1 April
    paid_this_year: Rupees
    earned_this_year: Rupees
    yearly_limit: Rupees | None  # when there is one account that has a limit

    average_rate: Price | None  # percent a year, weighted by what each is worth
    maturity_value: Rupees | None
    maturing_soon: Rupees  # in the next 12 months
    maturities: list[UpcomingOut]  # the next few

    instalments: Rupees  # a month, into recurring deposits
    next_instalment: date | None
    next_payout: PayoutOut | None
    units: Units | None  # only of one type that is counted in units
    contributions: list[ContributionOut]


class InvestmentTransactionOut(BaseModel):
    """Money that went into an investment, or came out of it, on one day."""

    investment_id: InvestmentId
    name: str
    type_name: str
    # OPENING, INSTALMENT, INTEREST or CLOSING of a deposit, or the kind of the entry that caused it
    what: str
    label: str | None
    on: date
    amount: Rupees
    direction: Literal["IN", "OUT"]  # seen from the investment
    account_id: AccountId | None
    account_name: str | None
    entry_id: InvestmentEntryId | None
    monthly: bool  # one entry stands for all months, so they can only be deleted together
    # What has to be deleted to take it away. Empty for interest, which is worked out
    removes: Literal["ENTRY", "CLOSING", "INVESTMENT"] | None


class InvestmentTransactionPage(BaseModel):
    total: int
    items: list[InvestmentTransactionOut]

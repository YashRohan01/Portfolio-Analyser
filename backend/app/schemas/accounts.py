from datetime import date
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints, field_validator, model_validator

from app.schemas.entries import EntryOut
from app.schemas.ids import AccountId, CategoryId, Ref
from app.schemas.in_the_way import InTheWay
from app.schemas.numbers import Rupees
from app.schemas.pages import Page
from app.schemas.transactions import not_in_future
from app.utils.dates import today

AccountType = Literal["SAVINGS", "SALARY", "CURRENT", "CREDIT_CARD", "WALLET", "CASH"]
CardShows = Literal["OWED", "LEFT"]  # what is owed on a card, or what is left of its limit
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
UpiId = Annotated[
    str, StringConstraints(strip_whitespace=True, to_lower=True, pattern=r"^[\w.\-]{2,60}@[A-Za-z0-9.]{2,30}$")
]
DayOfMonth = Annotated[int, Field(ge=1, le=31)]
Color = Annotated[str, StringConstraints(to_upper=True, pattern=r"^#[0-9A-Fa-f]{6}$")]
Balance = Annotated[Decimal, Field(max_digits=15, decimal_places=2)]


class AccountIn(BaseModel):
    """For a credit card, the opening balance is what was owed on that day.

    Only the type and the name are needed. Without an opening balance the account follows its statements and
    transactions, whatever their dates."""

    type: AccountType
    name: Name
    bank: Name | None = None
    last4: Annotated[str, StringConstraints(pattern=r"^\d{4}$")] | None = None
    color: Color | None = None
    upi_ids: list[UpiId] = Field(default=[], max_length=10)
    opening_balance: Balance | None = None
    opened_on: date | None = None  # today when only the balance is given
    low_balance: Annotated[Balance, Field(ge=0)] | None = None
    credit_limit: Annotated[Balance, Field(gt=0)] | None = None
    statement_day: DayOfMonth | None = None
    due_day: DayOfMonth | None = None
    card_shows: CardShows = "OWED"

    @field_validator("opened_on")
    @classmethod
    def has_begun(cls, value: date | None) -> date | None:
        return value and not_in_future(value)

    @model_validator(mode="after")
    def fits_the_type(self):
        if self.opening_balance is None:
            self.opened_on = None
        elif self.opened_on is None:
            self.opened_on = today()
        if self.type == "CREDIT_CARD":
            self.low_balance = None
            if self.card_shows == "LEFT" and self.credit_limit is None:
                raise ValueError("Enter the credit limit, so the credit left can be worked out")
        else:
            self.credit_limit = self.statement_day = self.due_day = None
            self.card_shows = "OWED"
        if self.type == "CASH":
            self.bank = self.last4 = None
            self.upi_ids = []
        self.upi_ids = list(dict.fromkeys(self.upi_ids))
        return self


class AccountOut(BaseModel):
    id: AccountId
    type: AccountType
    name: str
    bank: str | None
    last4: str | None
    color: str  # one of ours until the user picks one
    upi_ids: list[str]
    opening_balance: Rupees | None  # empty when the user gave none
    opened_on: date | None
    low_balance: Rupees | None
    credit_limit: Rupees | None
    statement_day: int | None
    due_day: int | None
    card_shows: CardShows
    closed_on: date | None
    balance: Rupees  # less than zero when it is owed
    available: Rupees  # what can still be spent
    next_due: date | None  # when the credit card bill is due next
    is_low: bool
    last_used: bool  # the account of the newest transaction, which forms start on


class BalanceIn(BaseModel):
    """What the bank says. For a credit card, what is owed."""

    balance: Balance


class StatementLine(BaseModel):
    on: date
    amount: Rupees  # into the account, or out of it when less than zero
    balance: Rupees
    label: str
    source: str
    ref: Ref
    entry: EntryOut | None = None
    trade: InTheWay | None = None  # the purchase or sale of a fund, stock or ETF behind it
    is_recurring: bool = False  # a SIP, a recurring payment or a deposit that repeats


class StatementPage(BaseModel):
    total: int
    items: list[StatementLine]


class BalancePoint(BaseModel):
    date: date
    balance: float


class BalanceTrend(BaseModel):
    """Several accounts added up, from the first day of a period to the last."""

    points: list[BalancePoint]
    now: Rupees
    before: Rupees  # on the first day
    added: Rupees  # opening balances of accounts that start within the period, which nobody earned in it
    change: Rupees  # what really came in or went out


class PlannedOut(BaseModel):
    """The next payment of a SIP, a recurring payment, a recurring deposit, a loan or a card."""

    kind: Literal["PAYMENT", "SIP", "INSTALMENT", "EMI", "CARD_BILL"]
    name: str
    on: date
    amount: Rupees
    is_estimate: bool  # a SIP that buys a fixed quantity, at the latest price
    ref: Ref
    account_id: AccountId | None
    account_name: str | None
    issuer: str | None  # the fund house, company or bank, for its logo
    isin: str | None
    category_id: CategoryId | None


class PlannedPage(Page[PlannedOut]):
    month: Rupees  # everything that is due within 30 days

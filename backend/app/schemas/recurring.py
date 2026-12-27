from datetime import date
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints, model_validator

from app.schemas.entries import Text
from app.schemas.ids import AccountId, CategoryId, InvestmentId, LoanId, RecurringId, Ref
from app.schemas.numbers import Rupees
from app.schemas.pages import Page
from app.schemas.schedule import IntervalUnit, RepeatOn, Schedule

Amount = Annotated[Decimal, Field(gt=0, max_digits=15, decimal_places=2)]


class RecurringPreview(Schedule):
    """`start_date` is the first payment, or the next one when a payment is changed."""

    amount: Amount


class RecurringIn(RecurringPreview):
    """Used for adding and for editing. Leave the category out to let the rules pick it."""

    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    account_id: AccountId
    category_id: CategoryId | None = None
    note: Text | None = None
    # What the money goes into. With neither it is only taken from the account.
    investment_id: InvestmentId | None = None
    loan_id: LoanId | None = None

    @model_validator(mode="after")
    def goes_into_one_thing(self):
        if self.investment_id is not None and self.loan_id is not None:
            raise ValueError("Choose one thing the money goes into")
        return self


class RecurringNew(RecurringIn):
    add_past: bool = True  # also record the payments between the first date and today


class RecurringChange(RecurringIn):
    """The end can lie before the next payment, also in the past. Then no more payments are made."""

    remove_later: bool = False  # also delete the payments that were recorded after the new end

    @model_validator(mode="after")
    def one_way_to_end(self):
        if self.end_date and self.installment_count:
            raise ValueError("Pick an end date or a number of payments, not both")
        return self


class PreviewOut(BaseModel):
    frequency: str
    past_count: int  # payments before today
    past_amount: Rupees
    next_date: date | None  # from today on


class PausedIn(BaseModel):
    paused: bool


class PlanOut(BaseModel):
    """What fills in the form for editing."""

    id: RecurringId
    category_id: CategoryId | None
    note: str | None
    investment_id: InvestmentId | None
    loan_id: LoanId | None
    interval_count: int
    interval_unit: IntervalUnit
    repeat_on: RepeatOn
    end_date: date | None
    paid_count: int  # those that are still recorded


class RecurringOut(BaseModel):
    """Anything that leaves an account again and again. SIPs, instalments and EMIs are listed from where they live."""

    kind: Literal["PAYMENT", "SIP", "INSTALMENT", "EMI"]
    ref: Ref
    name: str
    into: str | None  # the investment or loan it goes into, if it has another name
    amount: Rupees
    is_estimate: bool
    is_deducted: bool  # it is taken from the account by itself
    frequency: str
    next_date: date | None
    status: Literal["ACTIVE", "PAUSED", "FINISHED"]
    account_id: AccountId | None
    account_name: str | None
    issuer: str | None = None  # the bank, for its logo, where the name doesn't say it
    isin: str | None = None
    plan: PlanOut | None  # only for a PAYMENT, which is changed here


class RecurringPage(Page[RecurringOut]):
    month: Rupees  # what is due within 30 days


class LinkOut(BaseModel):
    """Something regular payments can go into.

    An investment or a loan gets a new recurring payment. A SIP or a recurring deposit has its own amount and dates,
    so only its account is chosen, and nothing is ever taken twice."""

    kind: Literal["INVESTMENT", "LOAN", "SIP", "INSTALMENT"]
    ref: Ref
    name: str
    detail: str
    amount: Rupees | None = None
    frequency: str | None = None
    next_date: date | None = None
    account_id: AccountId | None = None

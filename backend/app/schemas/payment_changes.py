"""Changing SIPs, recurring payments and EMIs, one or many at once. The user sees the old and the new one first."""

from datetime import date
from decimal import Decimal
from typing import Annotated, Literal, Self

from pydantic import BaseModel, Field, model_validator

from app.schemas.ids import AccountId, LoanId, RecurringId, Ref, SipId, VoiceRequestId
from app.schemas.numbers import Rupees, Units
from app.schemas.schedule import LATEST, IntervalUnit
from app.schemas.sips import NewSchedule, OwnUnits

Amount = Annotated[Decimal, Field(gt=0, max_digits=15, decimal_places=2)]
ChangedKind = Literal["SIP", "PAYMENT", "EMI"]


class PaymentChange(BaseModel):
    """What becomes different. Fields that are empty or left out stay as they are."""

    # One of these says which payment it is
    sip_id: SipId | None = None
    recurring_id: RecurringId | None = None
    loan_id: LoanId | None = None  # its EMI

    amount: Amount | None = None
    quantity: OwnUnits | None = None  # for a SIP that buys the same number of units each time
    schedule: NewSchedule | None = None
    end_date: date | None = Field(default=None, le=LATEST)
    # Said by itself, because an empty end comes back from the screen for every payment that keeps its end
    no_end: bool = False
    account_id: AccountId | None = None
    status: Literal["ACTIVE", "PAUSED", "STOPPED"] | None = None
    # The day of the payment to leave out. It is named, so that asking twice doesn't leave out two.
    skip: date | None = None

    @model_validator(mode="after")
    def is_about_one(self) -> Self:
        if sum(item is not None for item in (self.sip_id, self.recurring_id, self.loan_id)) != 1:
            raise ValueError("Choose one payment to change")
        return self

    @model_validator(mode="after")
    def one_size(self) -> Self:
        if self.quantity is not None and (self.sip_id is None or self.amount is not None):
            raise ValueError("Enter an amount or a quantity, not both")
        return self

    @model_validator(mode="after")
    def one_end(self) -> Self:
        if self.no_end and self.end_date is not None:
            raise ValueError("Pick an end date or no end, not both")
        return self

    @property
    def key(self) -> tuple[str, int]:
        found = (("SIP", self.sip_id), ("PAYMENT", self.recurring_id), ("EMI", self.loan_id))
        return next((kind, number) for kind, number in found if number is not None)


class PaymentChanges(BaseModel):
    """All of them are changed, or none."""

    changes: list[PaymentChange] = Field(min_length=1, max_length=200)
    voice_request_id: VoiceRequestId | None = None  # when they were asked for in the chat

    @model_validator(mode="after")
    def each_once(self) -> Self:
        named = [(item.sip_id, item.recurring_id, item.loan_id) for item in self.changes]
        if len(set(named)) < len(named):
            raise ValueError("The same payment is in the list twice")
        return self


class Terms(BaseModel):
    """A payment as it is, or as it will be."""

    amount: Rupees | None
    quantity: Units | None  # then the amount is an estimate
    frequency: str
    interval_count: int
    interval_unit: IntervalUnit
    next_date: date | None
    end_date: date | None
    account_id: AccountId | None
    account_name: str | None
    status: Literal["ACTIVE", "PAUSED", "STOPPED"]


class ChangedPayment(BaseModel):
    kind: ChangedKind
    ref: Ref
    name: str
    sip_kind: Literal["FUND", "STOCK", "ETF"] | None = None
    issuer: str | None  # the bank, for its logo, where the name doesn't say it
    before: Terms
    after: Terms
    change: PaymentChange  # what to send back to make it so
    is_sure: bool = True  # False when it isn't clear that this one was meant, so the user ticks it

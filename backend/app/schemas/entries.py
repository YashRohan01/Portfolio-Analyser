from datetime import date, datetime, time, timedelta
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints, field_validator, model_validator

from app.schemas.ids import AccountId, CategoryId, EntryId, Ref, VoiceRequestId
from app.schemas.numbers import Rupees
from app.schemas.transactions import not_in_future
from app.utils.dates import now

EntryKind = Literal["EXPENSE", "INCOME", "TRANSFER"]
Remember = Literal["ONCE", "ALWAYS", "ASK"]
CLOCKS_DIFFER = timedelta(minutes=5)  # a phone can be a little ahead of the server
Text = Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)]


class EntryDraft(BaseModel):
    """What is known about a transaction before it is saved."""

    kind: EntryKind = "EXPENSE"
    account_id: AccountId | None = None
    to_account_id: AccountId | None = None
    entry_date: date | None = None
    amount: Decimal | None = Field(default=None, gt=0, max_digits=15, decimal_places=2)
    payee: Text | None = None


class EntryIn(BaseModel):
    """Used for adding and for editing. Leave the category out to let the rules pick it."""

    kind: EntryKind
    account_id: AccountId
    to_account_id: AccountId | None = None
    entry_date: date
    entry_time: time | None = None  # in Indian time. Left out when editing, it stays as it was
    amount: Decimal = Field(gt=0, max_digits=15, decimal_places=2)
    payee: Text | None = None
    category_id: CategoryId | None = None
    note: Text | None = None
    voice_request_id: VoiceRequestId | None = None  # set when it was spoken; only used when adding
    # What to do the next time this payee turns up
    remember: Remember = "ONCE"

    _date = field_validator("entry_date")(not_in_future)

    @field_validator("entry_time")
    def to_the_minute(cls, value: time | None) -> time | None:
        return value and value.replace(second=0, microsecond=0, tzinfo=None)

    @model_validator(mode="after")
    def has_happened(self):
        if self.entry_time and datetime.combine(self.entry_date, self.entry_time) > now() + CLOCKS_DIFFER:
            raise ValueError("This time hasn't come yet. Pick an earlier one.")
        return self

    @model_validator(mode="after")
    def fits_the_kind(self):
        if self.kind == "TRANSFER":
            if self.to_account_id is None:
                raise ValueError("Choose the account the money went to")
            if self.to_account_id == self.account_id:
                raise ValueError("Choose two different accounts")
            self.payee = self.category_id = None
            self.remember = "ONCE"
        elif self.to_account_id is not None:
            raise ValueError("Only a transfer goes to another account")
        if self.remember != "ONCE" and not self.payee:
            raise ValueError("Enter who it was paid to, so it can be remembered")
        if self.remember == "ALWAYS" and self.category_id is None:
            raise ValueError("Choose the category to remember")
        return self


class EntriesIn(BaseModel):
    """Several that were told together. All of them are saved, or none."""

    entries: list[EntryIn] = Field(min_length=1, max_length=30)


class EntryOut(BaseModel):
    id: EntryId
    kind: str
    account_id: AccountId
    account_name: str
    to_account_id: AccountId | None
    to_account_name: str | None
    entry_date: date
    entry_time: time | None
    amount: Rupees
    payee: str | None
    category_id: CategoryId | None  # the subcategory if it has one, otherwise the main category
    category_name: str | None  # of the main category
    subcategory_name: str | None
    category_options: list[CategoryId] = []  # those that fit, while it has none; only in lists
    note: str | None
    source: str


class EntryPage(BaseModel):
    total: int
    items: list[EntryOut]


class Warning(BaseModel):
    kind: Literal["BALANCE", "LIMIT", "DUPLICATE", "DATE", "CLOSED"]
    text: str


class PayeeOut(BaseModel):
    payee: str
    count: int


class NoteOut(BaseModel):
    note: str


class SpendingPart(BaseModel):
    ref: Ref | None
    name: str
    amount: Rupees
    share: float  # of the whole it is a part of
    previous: Rupees  # in the period before this one
    # What it is made of: the subcategories of a category, or the categories of an account. Empty when nothing is known.
    parts: list["SpendingPart"] = []


class SpendingPoint(BaseModel):
    date: date  # the first day of the bar
    amount: float


class SpendingOut(BaseModel):
    since: date
    until: date
    previous_since: date
    previous_until: date
    total: Rupees
    previous: Rupees
    count: int
    step: Literal["DAY", "WEEK", "MONTH"]
    points: list[SpendingPoint]
    by_category: list[SpendingPart]
    by_payee: list[SpendingPart]
    by_account: list[SpendingPart]

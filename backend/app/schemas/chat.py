"""The chat: what the AI may make of a message, and what the user gets to check because of it."""

from datetime import date as Date
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.schemas.entries import EntryOut
from app.schemas.ids import AccountId, CategoryId, Ref, SipId, VoiceRequestId
from app.schemas.numbers import Rupees
from app.schemas.payment_changes import ChangedPayment
from app.schemas.schedule import IntervalUnit, RepeatOn
from app.schemas.spoken_investments import InvestmentDraftOut
from app.schemas.voice import VoiceDraftOut

Do = Literal["ADD", "CHANGE", "DELETE", "PAUSE", "RESUME", "STOP", "SKIP", "OPEN"]
Weekday = Literal["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"]
Week = Literal["FIRST", "SECOND", "THIRD", "FOURTH", "LAST"]
Thing = Literal[
    "SIP",
    "PAYMENT",
    "TRANSACTION",
    "TRADE",
    "HOLDING",
    "ASSET",
    "ACCOUNT",
    "LOAN",
    "GOAL",
    "CATEGORY",
    "RULE",
    "STATEMENT",
    "FAMILY",
    "SETTINGS",
    "OTHER",
]
PageName = Literal[
    "DASHBOARD",
    "WEALTH",
    "GOALS",
    "SPENDING",
    "ACCOUNTS",
    "RECURRING",
    "STATEMENTS",
    "CATEGORIES",
    "PORTFOLIO",
    "SIPS",
    "FUNDS",
    "STOCKS",
    "ASSETS",
    "FAMILY",
    "ANALYSIS",
    "TRANSACTIONS",
    "ACTIVITY",
    "SETTINGS",
]

# ---------- What the AI may answer. Every field has to be there, and is null or empty when it wasn't said. ----------


class _Answer(BaseModel):
    model_config = ConfigDict(extra="forbid")


class HeardAsk(_Answer):
    words: str | None
    do: Do
    thing: Thing
    names: list[str]
    all_of_them: bool | None
    but_not: list[str]
    sip_kind: Literal["FUND", "STOCK", "ETF"] | None
    paid_from: str | None
    old_amount: float | None
    old_date: str | None
    way: Literal["MORE", "LESS", "TO"] | None
    amount: float | None
    percent: float | None
    times: float | None
    units: float | None
    every: int | None
    interval: IntervalUnit | None
    date: str | None
    day_of_month: int | None
    weekday: Weekday | None
    week: Week | None
    end_date: str | None
    no_end: bool | None
    account: str | None
    new_name: str | None
    category: str | None
    note: str | None
    page: PageName | None


class HeardChat(_Answer):
    asks: list[HeardAsk]


# ---------- What the user wrote ----------

Words = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]


class MessageIn(BaseModel):
    text: Words
    # What the user said just before, the oldest first, so that "make it 700" can be understood
    earlier: list[Words] = Field(default=[], max_length=3)
    sip_id: SipId | None = None  # the SIP whose page is open, which is what "this SIP" means
    account_id: AccountId | None = None  # the account whose page is open, for a transaction that names none


# ---------- What the user gets to check. Nothing of it is saved. ----------


class PaymentsPart(BaseModel):
    """Old and new of every payment that would change."""

    type: Literal["PAYMENTS"] = "PAYMENTS"
    changes: list[ChangedPayment]
    notes: list[str]
    left_out: list[str] = []  # the ones that were to stay as they are, as in "all except Axis"


class MoneyPart(BaseModel):
    type: Literal["MONEY"] = "MONEY"
    draft: VoiceDraftOut


class SeveralMoneyPart(BaseModel):
    """Transactions that were told together, in their order. Each is saved by itself."""

    type: Literal["TRANSACTIONS"] = "TRANSACTIONS"
    drafts: list[VoiceDraftOut]


class InvestmentPart(BaseModel):
    type: Literal["INVESTMENT"] = "INVESTMENT"
    draft: InvestmentDraftOut


class FoundThing(BaseModel):
    thing: Thing
    ref: Ref
    name: str
    detail: str | None = None
    entry: EntryOut | None = None  # for a transaction


class Values(BaseModel):
    """What a form is filled in with. Empty fields were not mentioned."""

    name: str | None = None
    amount: Rupees | None = None
    date: Date | None = None
    end_date: Date | None = None
    interval_count: int | None = None
    interval_unit: IntervalUnit | None = None
    repeat_on: RepeatOn | None = None
    account_id: AccountId | None = None
    category_id: CategoryId | None = None
    note: str | None = None
    account_type: str | None = None
    bank: str | None = None
    asset_type: str | None = None


class FormPart(BaseModel):
    """A form with the new values in it: for something new, or for one of the things that were found."""

    type: Literal["FORM"] = "FORM"
    thing: Thing
    found: list[FoundThing] = []  # empty for something new. With several, the user picks one
    values: Values


class DeletePart(BaseModel):
    type: Literal["DELETE"] = "DELETE"
    found: list[FoundThing]
    total: int  # there can be more than are listed
    is_sure: bool  # False when the user has to say which of them


class StepPart(BaseModel):
    """One small change that needs no form."""

    type: Literal["STEP"] = "STEP"
    step: Literal[
        "ADD_CATEGORY", "RENAME_CATEGORY", "ADD_RULE", "SET_BALANCE", "SET_OWED", "CLOSE_ACCOUNT", "FINISH_GOAL"
    ]
    title: str
    before: str | None = None
    after: str | None = None
    ref: Ref | None = None
    values: Values


class OpenPart(BaseModel):
    type: Literal["OPEN"] = "OPEN"
    text: str
    label: str
    to: str


class TextPart(BaseModel):
    type: Literal["TEXT"] = "TEXT"
    text: str


Part = Annotated[
    PaymentsPart
    | MoneyPart
    | SeveralMoneyPart
    | InvestmentPart
    | FormPart
    | DeletePart
    | StepPart
    | OpenPart
    | TextPart,
    Field(discriminator="type"),
]


class ChatAnswer(BaseModel):
    request_id: VoiceRequestId
    transcript: str
    parts: list[Part]

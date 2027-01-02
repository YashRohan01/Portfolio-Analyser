"""A SIP or trades told by voice: what the AI may answer, and what the app makes of it."""

from datetime import date
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.ids import AccountId, VoiceRequestId
from app.schemas.mutual_funds import FundOut
from app.schemas.schedule import IntervalUnit, RepeatOn
from app.schemas.sips import PlannedDate, SipPlan
from app.schemas.trades import OwnAmount, OwnNumber, SaleIn, TradeIn
from app.schemas.voice import Highlight

# ---------- What the AI may answer. Every field has to be there, and is null when it wasn't said. ----------


class _Answer(BaseModel):
    model_config = ConfigDict(extra="forbid")


class HeardSip(_Answer):
    amount: float | None
    units: float | None
    every: int | None
    interval: IntervalUnit | None
    first_date: str | None
    last_date: str | None
    purchases: int | None
    months: int | None


class HeardChange(_Answer):
    from_date: str | None
    to_date: str | None
    skipped: bool | None
    amount: float | None
    times: float | None
    moved_to: str | None


class HeardTrade(_Answer):
    kind: Literal["BUY", "SELL"]
    date: str | None
    amount: float | None
    units: float | None
    everything: bool | None


class HeardInvestment(_Answer):
    name: str | None
    kind: Literal["FUND", "STOCK", "ETF"] | None
    sip: HeardSip | None
    changes: list[HeardChange]
    trades: list[HeardTrade]
    account: str | None
    others: bool | None


# ---------- What the forms are filled in with ----------


class SpokenSip(BaseModel):
    amount: Decimal | None = None
    quantity: Decimal | None = None
    interval_count: int = 1
    interval_unit: IntervalUnit = "MONTH"
    repeat_on: RepeatOn = "SAME_DAY"
    start_date: date | None = None
    end_date: date | None = None
    installment_count: int | None = None


class SpokenChange(BaseModel):
    """Planned purchases that went another way: skipped, for another amount, or on another day."""

    from_date: date
    to_date: date
    skipped: bool = False
    amount: OwnAmount | None = None
    times: Decimal | None = Field(default=None, gt=0, le=1000)  # of the usual amount or quantity
    moved_to: date | None = None


class SpokenTrade(BaseModel):
    """One trade as it was told. Any of it may still be missing."""

    kind: Literal["BUY", "SELL"]
    date: date
    amount: Decimal | None = None
    units: Decimal | None = None
    everything: bool = False


class SpokenStock(BaseModel):
    symbol: str
    name: str


class InvestmentDraft(BaseModel):
    """Nothing is saved yet. `notes` are for the person to look at before that."""

    transcript: str
    kind: Literal["FUND", "STOCK"] = "FUND"
    name: str | None = None  # as it was said
    fund: FundOut | None = None
    stock: SpokenStock | None = None
    sip: SpokenSip | None = None
    changes: list[SpokenChange] = []
    trades: list[SpokenTrade] = []
    account_id: AccountId | None = None
    notes: list[Highlight] = []


class InvestmentDraftOut(InvestmentDraft):
    request_id: VoiceRequestId


# ---------- Fitting it to the dates of the plan ----------


class ToldPlan(BaseModel):
    plan: SipPlan
    changes: list[SpokenChange] = Field(default=[], max_length=200)
    trades: list[TradeIn] = Field(default=[], max_length=100)


class ToldDate(PlannedDate):
    own_amount: OwnAmount | None = None
    own_units: OwnNumber | None = None


class ToldChange(BaseModel):
    planned: PlannedDate
    row: ToldDate


class ToldPurchase(ToldDate):
    after: int  # the place in the plan it follows, or -1


class ToldSale(SaleIn):
    after: int


class ToldDates(BaseModel):
    changed: list[ToldChange]
    added: list[ToldPurchase]
    sales: list[ToldSale]
    missed: list[str]  # what didn't fit the plan, in words

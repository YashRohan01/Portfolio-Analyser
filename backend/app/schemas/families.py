from datetime import date
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, Field, model_validator

from app.schemas.ids import InvestmentEntryId, InvestmentId, Ref, StockTransactionId, TransactionId
from app.schemas.numbers import Price, Ratio, Rupees, Units
from app.schemas.pages import Page
from app.schemas.portfolio import SummaryOut, TotalsOut


def _tidy(value: str) -> str:
    value = " ".join("".join(char if char.isprintable() else " " for char in value).split())
    if not value:
        raise ValueError("Enter a name")
    return value


class FamilyIn(BaseModel):
    name: Annotated[str, Field(min_length=1, max_length=60), AfterValidator(_tidy)]


class PersonIn(BaseModel):
    """A username or an email address, written in full."""

    who: Annotated[str, Field(min_length=1, max_length=254)]


class PersonOut(BaseModel):
    """Somebody who was found. Only their name and what was typed, never the other of username and email."""

    name: str
    who: str


class TokenIn(BaseModel):
    token: Annotated[str, Field(min_length=1, max_length=100)]


class MemberOut(BaseModel):
    id: str
    name: str
    username: str | None
    role: Literal["OWNER", "MEMBER"]
    joined_on: date
    is_you: bool


class InviteOut(BaseModel):
    """What the owner sees of an invite that has no answer yet."""

    id: str
    who: str
    sent_on: date
    expires_on: date
    is_expired: bool
    is_emailed: bool


class FamilyOut(BaseModel):
    id: str
    name: str
    is_owner: bool
    members: list[MemberOut]
    invites: list[InviteOut]  # only for the owner


class FamilyState(BaseModel):
    family: FamilyOut | None
    invites_waiting: int  # for this user. Who sent them is only said to somebody who has the link
    email_ready: bool  # whether invites are really sent


class InviteView(BaseModel):
    """What the invited person sees before they answer."""

    id: str
    family_name: str
    invited_by: str
    members: list[str]
    expires_on: date
    leaves_first: str | None  # the family they are in now, which they have to leave before


class HolderOut(BaseModel):
    member_id: str
    name: str
    units: Units | None
    invested: Rupees
    value: Rupees


class FamilyHoldingOut(BaseModel):
    asset_type: str
    ref: str | None  # a scheme code or symbol. Empty for what only its owner can open
    name: str
    category: str | None
    issuer: str | None
    units: Units | None
    price: Price | None
    price_date: date | None
    invested: Rupees
    value: Rupees
    total_gain: Rupees
    gain_ratio: Ratio | None
    yearly_return: float | None
    share: Ratio | None
    is_open: bool
    holders: list[HolderOut]


class FamilyHoldingPage(Page[FamilyHoldingOut]):
    held: int
    categories: list[str]


class MemberTotals(BaseModel):
    member_id: str
    name: str
    is_you: bool
    holding_count: int
    share: Ratio | None  # of what the family's holdings are worth
    totals: TotalsOut


class FamilySummary(SummaryOut):
    members: list[MemberTotals]


# ---------- What a user keeps from their family ----------

Level = Literal["SHOWN", "HIDDEN", "LEFT_OUT"]


class PrivacyIn(BaseModel):
    """The same level for any number of investments and transactions.

    Without a member it is for everybody who has no choice of their own. For a member, what everybody sees takes an
    earlier choice back.
    """

    level: Level
    member_id: str | None = Field(None, max_length=40)
    scheme_codes: list[Annotated[int, Field(gt=0, lt=2**31)]] = []
    symbols: list[str] = []
    investment_ids: list[InvestmentId] = []
    transaction_ids: list[TransactionId] = []
    stock_transaction_ids: list[StockTransactionId] = []
    entry_ids: list[InvestmentEntryId] = []

    @model_validator(mode="after")
    def _some(self) -> "PrivacyIn":
        count = sum(len(value) for name, value in self if name not in ("level", "member_id"))
        if not 1 <= count <= 100:
            raise ValueError("Choose between 1 and 100 at once")
        return self


class MemberLevel(BaseModel):
    """Somebody for whom it differs from what everybody sees."""

    member_id: str
    level: Level


class HeldKind(BaseModel):
    """A kind of investment the user has something of."""

    key: str  # MUTUAL_FUND, STOCK, or a type of other asset
    name: str


class PrivateHolding(BaseModel):
    """One of the user's own investments, and what the family, or the member that was asked for, sees of it."""

    asset_type: str
    ref: Ref
    name: str
    category: str | None
    issuer: str | None
    is_open: bool
    value: Rupees
    level: Level  # of the investment as a whole
    shown: Rupees  # how the value is divided, with the levels of its transactions
    hidden: Rupees
    left_out: Rupees
    kept_transactions: int  # that have a level of their own
    by_transaction: bool  # false for a deposit, which is a single thing
    level_for_all: Level  # what everybody without a choice of their own sees
    differs: list[MemberLevel]  # also with the same level, when only transactions differ


class PrivacyPage(Page[PrivateHolding]):
    kinds: list[HeldKind]  # of everything the user has
    held: int  # of the kind that was asked for, before searching and filtering
    shown: Rupees  # of everything the user has
    hidden: Rupees
    left_out: Rupees


class PrivateTransaction(BaseModel):
    id: Ref
    what: str  # BUY, SELL, DEPOSIT, WITHDRAW or INCOME
    on: date
    amount: Rupees
    units: Units | None
    label: str | None
    is_sip: bool
    monthly: bool  # repeats every month, and all of it has one level
    level: Level
    level_for_all: Level
    differs: list[MemberLevel]


class PrivateTransactionPage(Page[PrivateTransaction]):
    level: Level  # of the investment, which counts for every transaction that isn't stricter

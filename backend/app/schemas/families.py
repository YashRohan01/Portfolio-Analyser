from datetime import date
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, Field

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
    ref: str | None  # a scheme code or symbol. Empty for other assets, whose pages only their owner can open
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

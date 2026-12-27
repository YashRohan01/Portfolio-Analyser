from datetime import date
from decimal import Decimal
from typing import Annotated, Literal, Self

from pydantic import BaseModel, Field, StringConstraints, model_validator

from app.schemas.ids import AccountId, GoalId, GoalLinkId, Ref
from app.schemas.numbers import Ratio, Rupees
from app.schemas.pages import Page
from app.schemas.schedule import LATEST

GoalKind = Literal["EMERGENCY", "HOUSE", "EDUCATION", "WEDDING", "VEHICLE", "TRAVEL", "RETIREMENT", "LOAN", "OTHER"]
ReturnKind = Literal["SHARES", "DEBT", "GOLD", "CASH", "OTHER"]
AssetType = Literal["MUTUAL_FUND", "STOCK", "INVESTMENT", "ACCOUNT"]
# DONE: the user finished it. NOTHING_LINKED: no money counts for it yet, so there is nothing to work out.
GoalStatus = Literal["ON_TRACK", "NEARLY", "BEHIND", "NOTHING_LINKED", "DONE"]

Amount = Annotated[Decimal, Field(gt=0, max_digits=15, decimal_places=2)]
Percent = Annotated[Decimal, Field(ge=0, le=30, decimal_places=2)]


class LinkIn(BaseModel):
    """A share of an investment, or an amount in an account."""

    asset_type: AssetType
    ref: Annotated[str, StringConstraints(max_length=60)]  # scheme code, symbol or public id
    share: Annotated[Decimal, Field(gt=0, le=100, decimal_places=2)] | None = None
    amount: Amount | None = None
    counts_regular: bool = True

    @model_validator(mode="after")
    def one_size(self) -> Self:
        if self.asset_type == "ACCOUNT" and (self.amount is None or self.share is not None):
            raise ValueError("Enter how many rupees of the account count")
        if self.asset_type != "ACCOUNT" and (self.share is None or self.amount is not None):
            raise ValueError("Enter which share of the investment counts")
        return self


class GoalIn(BaseModel):
    """Used for adding and for editing."""

    kind: GoalKind
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
    target_amount: Amount  # in today's money
    target_date: Annotated[date, Field(le=LATEST)]
    inflation: Percent = Decimal(6)
    monthly: Annotated[Decimal, Field(ge=0, max_digits=15, decimal_places=2)] = Decimal(0)
    monthly_in: ReturnKind = "DEBT"
    links: Annotated[list[LinkIn], Field(max_length=100)] = []

    @model_validator(mode="after")
    def each_once(self) -> Self:
        if len({(link.asset_type, link.ref) for link in self.links}) < len(self.links):
            raise ValueError("The same investment is in the list twice")
        return self


class GoalPreview(GoalIn):
    goal_id: GoalId | None = None  # when a goal is edited


class GoalOut(BaseModel):
    id: GoalId | None  # none in a preview
    kind: GoalKind
    name: str
    target_amount: Rupees  # in the money of `priced_on`
    priced_on: date
    target_date: date
    inflation: Ratio  # percent a year
    monthly: Rupees  # besides SIPs and other linked payments
    monthly_in: ReturnKind
    done_on: date | None
    status: GoalStatus
    is_due: bool  # its date is today or has passed
    target: Rupees  # needed on the date, after prices rose
    now: Rupees  # what counts for it today
    each_month: Rupees  # everything that is added each month
    expected: Rupees  # on its date
    low: Rupees
    high: Rupees
    reached: Ratio  # expected / target
    more_each_month: Rupees | None  # to close the gap. None if there is none, or no month left
    enough_on: date | None  # when the same money is enough, if it isn't in time
    sold: int  # investments that were sold in part, where Kosh doesn't know yet if the money still counts


class LinkOut(BaseModel):
    id: GoalLinkId | None
    asset_type: AssetType
    ref: Ref
    name: str
    detail: str
    share: Ratio | None  # percent
    amount: Rupees | None
    counts_regular: bool
    value: Rupees  # what counts today
    each_month: Rupees
    rate: Ratio  # percent a year it is expected to bring
    rate_is_own: bool  # agreed or published, not assumed by the user
    matures_on: date | None
    is_gone: bool  # nothing is left of it
    sold: Rupees | None  # its part of what was sold since, until the user says where that went


class GoalPoint(BaseModel):
    date: date
    low: float
    expected: float
    high: float
    target: float


class PastOut(BaseModel):
    """What an index fund brought a year, in every period as long as the goal has left."""

    index: str
    years: int
    low: float
    middle: float
    high: float
    since: date


class GoalDetail(GoalOut):
    links: list[LinkOut]
    points: list[GoalPoint]
    past: PastOut | None


class GoalPage(Page[GoalOut]):
    running: int  # not done yet
    on_track: int
    more_each_month: Rupees  # for all goals together
    invested: Rupees
    without_goal: Rupees  # investments that count for no goal


class ChoiceOut(BaseModel):
    """Something that can count for a goal, and how much of it is still free."""

    asset_type: AssetType
    ref: Ref
    name: str
    detail: str
    value: Rupees
    each_month: Rupees
    returns: ReturnKind
    free_share: Ratio | None  # percent
    free_amount: Rupees | None


class ChoicePage(Page[ChoiceOut]):
    pass


class GoalOfOut(BaseModel):
    """A goal that a fund, stock or other investment counts for."""

    id: GoalId
    name: str
    kind: GoalKind
    share: Ratio


class OrderIn(BaseModel):
    ids: Annotated[list[GoalId], Field(min_length=1, max_length=100)]  # the most important first


class DoneIn(BaseModel):
    done: bool


class SoldIn(BaseModel):
    """Where the money of a sale went. With an account it still counts for the goal, and without one it was spent."""

    account_id: AccountId | None = None


class ReturnsIn(BaseModel):
    """Percent a year."""

    shares: Percent
    debt: Percent
    gold: Percent
    cash: Percent
    other: Percent


class ReturnsOut(BaseModel):
    shares: Ratio
    debt: Ratio
    gold: Ratio
    cash: Ratio
    other: Ratio
    spread: dict[ReturnKind, float]  # how much lower and higher the range is
    usual: dict[ReturnKind, float]  # before the user changes anything

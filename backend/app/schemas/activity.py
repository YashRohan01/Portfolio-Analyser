from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import BaseModel, Field

from app.schemas.ids import ActivityId, Ref
from app.schemas.in_the_way import InTheWay
from app.schemas.pages import Page

About = Literal[
    "FUND",
    "STOCK",
    "SIP",
    "ASSET",
    "LOAN",
    "ACCOUNT",
    "PAYMENT",
    "RECURRING",
    "GOAL",
    "FAMILY",
    "CATEGORY",
    "STATEMENT",
    "UNDO",
    "OTHER",
]
Area = Literal["INVESTMENTS", "MONEY"]


class Place(BaseModel):
    """The page where something happened."""

    page: Literal[
        "FUND",
        "STOCK",
        "SIP",
        "ASSET",
        "ACCOUNT",
        "GOAL",
        "STATEMENT",
        "PAYMENTS",
        "RECURRING",
        "LOANS",
        "GOALS",
        "CATEGORIES",
        "FAMILY",
    ]
    ref: Ref | None = None  # whose page: a scheme code, a symbol or an id
    show: Ref | None = None  # the transaction on it, if it is still there
    on: date | None = None  # the day of that transaction


class ActivityOut(BaseModel):
    id: ActivityId
    about: About
    title: str
    detail: str | None
    by_app: bool  # Kosh did it on its own, such as a SIP purchase that came up
    on: datetime
    undone_on: datetime | None
    can_undo: bool
    can_put_back: bool
    place: Place | None = None  # empty when there is nothing left to look at


class ActivityPage(Page[ActivityOut]):
    pass


class UndoIn(BaseModel):
    ids: Annotated[list[ActivityId], Field(min_length=1, max_length=100)]


class UndoPlan(BaseModel):
    """What else has to go, because it builds on what was chosen. Only the first ones are listed."""

    later_count: int
    later: list[ActivityOut]
    problem: str | None  # why it can't be undone, in words
    in_the_way: InTheWay | None = None  # the transaction behind the problem


class UndoConfirmed(UndoIn):
    later_count: Annotated[int, Field(ge=0)] = 0  # as the user saw it, so nothing else is undone unseen


class UndoneOut(BaseModel):
    id: ActivityId  # of the undo itself, which can be put back
    count: int

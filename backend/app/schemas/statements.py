from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, Field, model_validator

from app.schemas.entries import EntryKind
from app.schemas.ids import AccountId, CategoryId, StatementId, StatementLineId
from app.schemas.numbers import Rupees

Part = Literal["ASK", "SORTED", "KNOWN", "IMPORTED", "LEFT_OUT"]  # IMPORTED came with another statement already


class StatementOut(BaseModel):
    """An imported statement. Until it is saved, nothing in it counts."""

    id: StatementId
    account_id: AccountId
    account_name: str
    file_name: str
    status: Literal["REVIEW", "SAVED"]
    since: date
    until: date
    created_at: datetime
    lines: int
    unread: int
    breaks: int
    has_balance: bool  # so the lines could be checked against it
    closing_balance: Rupees | None
    names_account: bool | None
    money_in: Rupees
    money_out: Rupees
    asks: int  # groups that have no answer yet
    counts: dict[Part, int]  # lines in each part
    duplicates: int  # lines like what was typed or comes by itself, also those that are added anyway
    can_start_here: bool  # the account can start with this statement, so its past balances are right
    starts_here: bool
    account_starts: date | None  # empty when the user gave no starting amount
    off_by: Rupees | None  # how far the payments of a card are from its total due, when both are known


class StatementLook(BaseModel):
    """What a file says about itself, and the account it seems to be for. Nothing of it is kept."""

    bank: str | None
    is_card: bool
    last4: str | None  # of the account or card number that is printed on it
    since: date
    until: date
    lines: int
    account_id: AccountId | None  # the account it seems to be for
    # Why that one: its number is on the file, it is the only one at this bank, or the only one it can be
    match: Literal["NUMBER", "BANK", "ONLY"] | None
    possible: int  # accounts that fit equally well, when there is more than one


class StatementGroup(BaseModel):
    """Lines with the same payee, all in or all out."""

    key: str
    payee: str | None
    is_in: bool
    count: int
    total: Rupees
    since: date
    until: date
    kind: EntryKind
    category_id: CategoryId | None
    category_name: str | None
    subcategory_name: str | None
    is_mixed: bool  # its lines were sorted differently
    note: str | None
    notes_differ: bool  # its lines have different notes, so there is no single one to show
    other_account_id: AccountId | None
    reason: str
    same_as: str | None
    sample: str  # as the bank wrote one of them


class StatementLineOut(BaseModel):
    id: StatementLineId
    line_date: date
    description: str
    amount: Rupees
    kind: EntryKind
    payee: str | None
    category_id: CategoryId | None
    category_name: str | None
    subcategory_name: str | None
    other_account_id: AccountId | None
    note: str | None
    same_as: str | None
    is_left_out: bool


class PrintedLineOut(StatementLineOut):
    """A line in its place in the statement."""

    part: Part
    balance: Rupees | None  # after this line; empty when the file has none, or when lines are missing
    group: StatementGroup  # everything that is sorted together with it


class LineChoice(BaseModel):
    """What some lines are. Name one group, or single lines of it."""

    part: Part
    key: str
    is_in: bool
    line_ids: Annotated[list[StatementLineId], Field(max_length=500)] | None = None  # empty = all of the group
    kind: EntryKind | None = None
    category_id: CategoryId | None = None
    other_account_id: AccountId | None = None
    is_left_out: bool | None = None
    note: Annotated[str, Field(max_length=200)] | None = None  # empty = as it was; an empty text takes it away
    remember: bool = False  # use the category for this payee from now on

    @model_validator(mode="after")
    def fits(self):
        if self.kind is None and self.is_left_out is None:
            raise ValueError("Choose what these are")
        if self.kind == "TRANSFER":
            self.category_id = None
            self.remember = False
        else:
            self.other_account_id = None
        if self.remember and self.category_id is None:
            raise ValueError("Choose the category to remember")
        return self


# Of transactions with the same date and amount: only those in the app, as many as the statement has, or every one
Keep = Literal["RECORDED", "STATEMENT", "ALL"]


class DuplicateLine(BaseModel):
    id: StatementLineId
    payee: str | None
    description: str


class DuplicateOut(BaseModel):
    """One day and amount that is in the app already and in the statement again."""

    line_date: date
    amount: Rupees
    recorded: list[str]  # what the app has
    lines: list[DuplicateLine]
    keep: Keep | None  # empty when the lines were chosen one by one


class DuplicateChoice(BaseModel):
    line_date: date
    amount: Decimal
    keep: Keep


class DuplicatesIn(BaseModel):
    everything: Keep | None = None  # for all that aren't among the choices
    choices: Annotated[list[DuplicateChoice], Field(max_length=2000)] = []


class StatementSaveIn(BaseModel):
    start_here: bool = False

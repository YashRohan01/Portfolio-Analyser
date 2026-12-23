from typing import Annotated, Literal

from pydantic import BaseModel, StringConstraints, model_validator

from app.schemas.ids import CategoryId, RuleId

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
CategoryKind = Literal["EXPENSE", "INCOME"]
ApplyTo = Literal["NONE", "UNCATEGORISED", "ALL"]


class CategoryIn(BaseModel):
    kind: CategoryKind = "EXPENSE"
    name: Name
    parent_id: CategoryId | None = None  # the main category, for a subcategory


class CategoryChange(BaseModel):
    name: Name | None = None
    is_hidden: bool | None = None


class CategoryOut(BaseModel):
    id: CategoryId
    parent_id: CategoryId | None  # empty for a main category
    key: str | None
    kind: CategoryKind
    name: str
    is_hidden: bool


class SuggestionOut(BaseModel):
    category_id: CategoryId | None  # a subcategory when one fits, otherwise a main category
    # Where it came from. ASK means that the user wants to be asked every time,
    # UNKNOWN that nothing fits yet.
    reason: Literal["REMEMBERED", "KEYWORD", "MERCHANT", "WORDS", "ASK", "UNKNOWN"]
    options: list[CategoryId] = []  # all that fit, when there are several


class RuleIn(BaseModel):
    kind: CategoryKind = "EXPENSE"
    match: Literal["PAYEE", "KEYWORD"]
    text: Name
    category_id: CategoryId | None = None  # empty = ask each time
    # Which past transactions to put in the category as well
    apply_to: ApplyTo = "NONE"

    @model_validator(mode="after")
    def keyword_needs_category(self):
        if self.match == "KEYWORD" and self.category_id is None:
            raise ValueError("Choose the category for this word")
        return self


class RuleOut(BaseModel):
    id: RuleId
    kind: CategoryKind
    match: Literal["PAYEE", "KEYWORD"]
    text: str
    category_id: CategoryId | None
    category_name: str | None  # of the main category
    subcategory_name: str | None
    used: int  # past transactions it fits


class RulePage(BaseModel):
    total: int
    items: list[RuleOut]


class RuleSaved(RuleOut):
    changed: int  # past transactions that were moved to the category

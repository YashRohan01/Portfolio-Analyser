from pydantic import BaseModel

from app.schemas.numbers import Ratio, Rupees
from app.schemas.pages import Page
from app.schemas.portfolio import SliceOut


class ScorePart(BaseModel):
    key: str
    name: str
    score: int  # 0 to 100
    counts_for: float  # its part of the whole score. Together they make 1
    detail: str  # what was found
    how: str  # how the score of this part is worked out
    is_good: bool


class ComparedItem(BaseModel):
    """One of the things that were chosen."""

    key: str  # such as MUTUAL_FUND:122639
    name: str
    is_owned: bool
    amount: Rupees
    share: Ratio  # of everything that was chosen
    companies: int
    only_here: float | None  # how much of its money in shares is in companies that none of the others hold
    is_known: bool  # false for a fund whose holdings aren't known yet


class PairItem(BaseModel):
    key: str
    name: str


class PairOut(BaseModel):
    first: PairItem
    second: PairItem
    share: float  # how much of the two is the same
    companies: int  # that both hold


class DiversityOut(BaseModel):
    """The report on whatever was chosen. A figure is null when it can't be worked out."""

    score: int | None
    parts: list[ScorePart]
    amount: Rupees
    items: list[ComparedItem]  # the largest ones
    item_count: int
    funds: int
    funds_known: int
    month: str | None  # the oldest month among the lists of holdings
    company_count: int
    shared_count: int  # companies that two or more hold
    shared_money: float | None  # the part of the money in shares that is in those
    effective_companies: float | None
    average_overlap: float | None
    pairs: list[PairOut]  # those with the most in common
    pair_count: int  # that could be compared
    largest: list[SliceOut]  # companies, by their part of the money in shares
    kinds: list[SliceOut]
    sizes: list[SliceOut]
    industries: list[SliceOut]
    credit: str
    credit_url: str


class Holder(BaseModel):
    key: str
    name: str
    weight: float  # the part of its money that is in this company


class DiversityCompany(BaseModel):
    name: str
    isin: str | None
    industry: str | None
    amount: Rupees
    share: Ratio  # of everything that was chosen
    overlap: float  # how much of it is the same in two investments. Over all companies this makes the average overlap
    holders: list[Holder]  # those with the largest part first
    holder_count: int


class DiversityCompanies(Page[DiversityCompany]):
    pass

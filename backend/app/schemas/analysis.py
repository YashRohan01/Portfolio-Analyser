from typing import Literal

from pydantic import BaseModel

from app.schemas.market import HoldingFund, HoldingFunds
from app.schemas.numbers import Ratio, Rupees
from app.schemas.pages import Page


class PartOut(BaseModel):
    """One part of the money, such as everything in large companies."""

    name: str
    value: Rupees  # worth now
    invested: Rupees
    count: int  # how many different things are in it


class AnalysisOut(BaseModel):
    """The whole portfolio, with every fund replaced by what is inside it. Largest parts come first."""

    value: Rupees
    invested: Rupees
    kinds: list[PartOut]  # equity, debt, gold and so on
    instruments: list[PartOut]  # what the user bought: funds, stocks, deposits
    sizes: list[PartOut]  # equity by company size
    debt: list[PartOut]  # debt by who owes the money
    indexes: list[PartOut]  # index funds and ETFs by the index they follow
    funds: int
    funds_known: int  # funds whose holdings are stored
    month: str | None  # the oldest month among those holdings
    credit: str
    credit_url: str


Group = Literal["equity", "debt", "other"]
Size = Literal["Large", "Mid", "Small", "Other"]


class InsideOut(BaseModel):
    """One share, bond or other thing that the user owns, directly or through funds."""

    name: str
    isin: str | None
    symbol: str | None  # set for a stock that the user bought directly
    detail: str | None  # the industry, or the credit rating of a bond
    size: Size | None
    value: Rupees
    invested: Rupees
    share: Ratio  # of the whole portfolio
    funds: int  # how many of the user's funds hold it
    direct: bool


class InsidePage(Page[InsideOut]):
    held: int  # before searching and filtering


class OwnerFund(HoldingFund):
    yours: Rupees | None  # what the user has in this holding through the fund


class OwnerFunds(HoldingFunds):
    items: list[OwnerFund]
    mine: list[OwnerFund]  # the ones the user has money in, wherever they are in the list

from datetime import date

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.numbers import Price
from app.schemas.pages import Page


class FundOut(BaseModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    scheme_code: int
    scheme_name: str = Field(validation_alias="full_name")
    # True when AMFI leaves out the plan and it was worked out from the ISINs and the NAV
    plan_is_worked_out: bool
    fund_house: str | None
    category: str | None
    latest_nav: Price | None
    latest_nav_date: date | None


class FundPage(Page[FundOut]):
    pass


class FundHouse(BaseModel):
    name: str
    count: int  # funds and plans that are still open


class Weight(BaseModel):
    name: str
    weight: float  # percent of the fund


class FundHoldingRow(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    name: str
    isin: str | None
    industry: str | None
    asset: str
    weight: float  # percent of the fund
    cap: str | None


class FundPortfolioOut(BaseModel):
    month: str
    assets: dict[str, float]
    market_cap: dict[str, float]
    source_url: str | None
    credit: str
    credit_url: str
    holding_count: int
    top_5: float  # percent of the fund in its five largest holdings
    top_20: float
    industries: list[Weight]  # of the shares it holds, largest first

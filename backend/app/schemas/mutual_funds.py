from datetime import date

from pydantic import BaseModel, ConfigDict

from app.schemas.numbers import Price


class FundOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    scheme_code: int
    scheme_name: str | None
    fund_house: str | None
    category: str | None
    latest_nav: Price | None
    latest_nav_date: date | None

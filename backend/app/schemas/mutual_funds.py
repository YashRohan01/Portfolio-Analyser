from datetime import date
from decimal import Decimal

from pydantic import BaseModel, ConfigDict


class FundOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    scheme_code: int
    scheme_name: str | None
    fund_house: str | None
    category: str | None
    latest_nav: Decimal | None
    latest_nav_date: date | None

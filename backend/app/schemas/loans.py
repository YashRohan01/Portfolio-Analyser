from datetime import date
from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, Field, field_validator, model_validator

from app.schemas.accounts import DayOfMonth, Name
from app.schemas.ids import AccountId, LoanId
from app.schemas.numbers import Rupees
from app.schemas.transactions import not_in_future

Owed = Annotated[Decimal, Field(ge=0, max_digits=15, decimal_places=2)]


class LoanChange(BaseModel):
    name: Name
    lender: Name | None = None
    emi: Annotated[Decimal, Field(gt=0, max_digits=15, decimal_places=2)] | None = None
    emi_day: DayOfMonth | None = None
    account_id: AccountId | None = None

    @model_validator(mode="after")
    def day_needs_an_emi(self):
        if self.emi_day is not None and self.emi is None:
            raise ValueError("Enter the EMI as well as its day")
        return self


class OwedIn(BaseModel):
    """What the lender says is owed on a day."""

    owed: Owed
    on: date

    _date = field_validator("on")(not_in_future)


class LoanIn(LoanChange, OwedIn):
    pass


class LoanOut(BaseModel):
    id: LoanId
    name: str
    lender: str | None
    emi: Rupees | None
    emi_day: int | None
    account_id: AccountId | None
    account_name: str | None
    owed: Rupees
    updated_on: date
    next_due: date | None

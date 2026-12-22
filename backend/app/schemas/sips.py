from datetime import date
from datetime import date as Date
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from app.schemas.numbers import Price, Rupees, Units

IntervalUnit = Literal["DAY", "WEEK", "MONTH", "YEAR"]

EARLIEST, LATEST = date(1990, 1, 1), date(2100, 1, 1)


class SipPlan(BaseModel):
    """What the user fills in before seeing the list of purchase dates."""

    scheme_code: int
    amount: Decimal = Field(ge=1, max_digits=15, decimal_places=2)
    interval_count: int = Field(ge=1, le=365)
    interval_unit: IntervalUnit
    start_date: date = Field(ge=EARLIEST, le=LATEST)
    # At most one of these. With neither, the SIP runs until it is stopped.
    end_date: date | None = Field(default=None, le=LATEST)
    installment_count: int | None = Field(default=None, ge=1, le=3000)

    @model_validator(mode="after")
    def one_way_to_end(self):
        if self.end_date and self.installment_count:
            raise ValueError("Pick an end date or a number of instalments, not both")
        if self.end_date and self.end_date < self.start_date:
            raise ValueError("The end date is before the start date")
        return self


class PlannedDate(BaseModel):
    sequence: int
    date: Date
    selected: bool
    is_past: bool
    note: str | None = None
    nav: Price | None = None
    nav_date: Date | None = None
    units: Units | None = None


class SipPreview(BaseModel):
    frequency: str
    dates: list[PlannedDate]
    first_nav_date: date | None
    warning: str | None = None


class ChosenDate(BaseModel):
    sequence: int = Field(ge=0, le=100_000)
    date: Date = Field(ge=EARLIEST, le=LATEST)
    selected: bool = True


class SipCreate(SipPlan):
    dates: list[ChosenDate] = Field(min_length=1, max_length=3000)

    @model_validator(mode="after")
    def dates_make_sense(self):
        seen: set[Date] = set()
        for item in self.dates:
            if item.date in seen:
                raise ValueError(f"{item.date:%d %b %Y} is in the list twice")
            seen.add(item.date)
        if len({item.sequence for item in self.dates}) < len(self.dates):
            raise ValueError("Two dates have the same place in the plan")
        if not any(item.selected for item in self.dates):
            raise ValueError("Select at least one date")
        return self


class SipChange(BaseModel):
    amount: Decimal | None = Field(default=None, ge=1, max_digits=15, decimal_places=2)
    end_date: date | None = Field(default=None, le=LATEST)
    status: Literal["ACTIVE", "PAUSED", "STOPPED"] | None = None


class InstallmentChange(BaseModel):
    date: Date | None = Field(default=None, ge=EARLIEST, le=LATEST)
    amount: Decimal | None = Field(default=None, ge=1, max_digits=15, decimal_places=2)
    skipped: bool | None = None


class InstallmentOut(BaseModel):
    id: int
    sequence: int
    date: Date
    amount: Rupees
    # WAITING means the date has passed but its NAV isn't published yet
    status: Literal["POSTED", "SCHEDULED", "WAITING", "SKIPPED"]
    transaction_id: int | None
    nav: Price | None
    nav_date: Date | None
    units: Units | None


class SipOut(BaseModel):
    id: int
    scheme_code: int
    scheme_name: str | None
    amount: Rupees
    frequency: str
    interval_count: int
    interval_unit: IntervalUnit
    start_date: date
    end_date: date | None
    status: Literal["ACTIVE", "PAUSED", "STOPPED", "FINISHED"]
    next_date: date | None
    posted_count: int
    scheduled_count: int
    skipped_count: int
    invested: Rupees
    units: Units
    value: Rupees


class SipDetail(SipOut):
    installments: list[InstallmentOut]

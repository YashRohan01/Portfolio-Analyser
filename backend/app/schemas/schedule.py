"""How often something repeats: a SIP or a recurring payment."""

from datetime import date
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from app.calculations.schedule import is_last_of_its_weekday
from app.schemas.numbers import Rupees

IntervalUnit = Literal["DAY", "WEEK", "MONTH", "YEAR"]
RepeatOn = Literal["SAME_DAY", "SAME_WEEKDAY", "LAST_WEEKDAY"]

EARLIEST, LATEST = date(1990, 1, 1), date(2100, 1, 1)


def rule_for(unit: IntervalUnit, repeat_on: RepeatOn, first: date) -> RepeatOn:
    """Only months can repeat on a weekday of the month."""
    if unit != "MONTH":
        return "SAME_DAY"
    if repeat_on == "LAST_WEEKDAY" and not is_last_of_its_weekday(first):
        raise ValueError(f"{first:%d %b %Y} is not the last {first:%A} of its month")
    return repeat_on


class LaterOut(BaseModel):
    """What was already recorded after a day that is to become the end."""

    count: int
    amount: Rupees


class Schedule(BaseModel):
    interval_count: int = Field(ge=1, le=365)
    interval_unit: IntervalUnit
    # Only for months: the same date, the same weekday (fourth Friday) or the last such weekday
    repeat_on: RepeatOn = "SAME_DAY"
    start_date: date = Field(ge=EARLIEST, le=LATEST)
    # At most one of these. With neither, it goes on until it is stopped.
    end_date: date | None = Field(default=None, le=LATEST)
    installment_count: int | None = Field(default=None, ge=1, le=3000)

    @model_validator(mode="after")
    def one_way_to_end(self):
        if self.end_date and self.installment_count:
            raise ValueError("Pick an end date or a number of instalments, not both")
        if self.end_date and self.end_date < self.start_date:
            raise ValueError("The end date is before the start date")
        return self

    @model_validator(mode="after")
    def weekday_rule_fits(self):
        self.repeat_on = rule_for(self.interval_unit, self.repeat_on, self.start_date)
        return self

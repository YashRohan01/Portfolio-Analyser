from datetime import date, time
from datetime import date as Date
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, Field, model_validator

from app.calculations.schedule import is_last_of_its_weekday
from app.schemas.ids import AccountId, InstallmentId, Ref, SipId
from app.schemas.numbers import Price, Rupees, Units
from app.schemas.pages import Page
from app.schemas.price_time import PriceAt, TradingTime
from app.schemas.stocks import Symbol

IntervalUnit = Literal["DAY", "WEEK", "MONTH", "YEAR"]
RepeatOn = Literal["SAME_DAY", "SAME_WEEKDAY", "LAST_WEEKDAY"]

# What the user may type instead of the plan's amount, the published NAV and the units worked out from them
OwnAmount = Annotated[Decimal, Field(ge=1, max_digits=15, decimal_places=2)]
OwnNav = Annotated[Decimal, Field(gt=0, max_digits=16, decimal_places=6)]
OwnUnits = Annotated[Decimal, Field(gt=0, max_digits=18, decimal_places=6)]

EARLIEST, LATEST = date(1990, 1, 1), date(2100, 1, 1)


def _time_for(price_at: PriceAt | None, price_time: time | None) -> time | None:
    if price_at != "CUSTOM":
        return None
    if price_time is None:
        raise ValueError("Enter the time of the purchase")
    return price_time


def _rule_for(unit: IntervalUnit, repeat_on: RepeatOn, first: date) -> RepeatOn:
    """Only months can repeat on a weekday of the month."""
    if unit != "MONTH":
        return "SAME_DAY"
    if repeat_on == "LAST_WEEKDAY" and not is_last_of_its_weekday(first):
        raise ValueError(f"{first:%d %b %Y} is not the last {first:%A} of its month")
    return repeat_on


class SipPlan(BaseModel):
    """What the user fills in before seeing the list of purchase dates."""

    # One of these: a fund, or a stock or ETF
    scheme_code: int | None = None
    symbol: Symbol | None = None
    # One of these: the same money each time, or the same number of units
    amount: OwnAmount | None = None
    quantity: OwnUnits | None = None
    # The price of the day a stock or ETF is bought at. A fund has only its NAV.
    price_at: PriceAt = "CLOSE"
    price_time: TradingTime | None = None  # for CUSTOM
    interval_count: int = Field(ge=1, le=365)
    interval_unit: IntervalUnit
    # Only for months: the same date, the same weekday (fourth Friday) or the last such weekday
    repeat_on: RepeatOn = "SAME_DAY"
    start_date: date = Field(ge=EARLIEST, le=LATEST)
    # At most one of these. With neither, the SIP runs until it is stopped.
    end_date: date | None = Field(default=None, le=LATEST)
    installment_count: int | None = Field(default=None, ge=1, le=3000)

    @model_validator(mode="after")
    def buys_one_thing(self):
        if (self.scheme_code is None) == (self.symbol is None):
            raise ValueError("Pick one fund, stock or ETF")
        return self

    @model_validator(mode="after")
    def one_size(self):
        if (self.amount is None) == (self.quantity is None):
            raise ValueError("Enter an amount or a quantity")
        return self

    @model_validator(mode="after")
    def time_fits(self):
        if self.symbol is None:
            self.price_at = "CLOSE"
        self.price_time = _time_for(self.price_at, self.price_time)
        return self

    @model_validator(mode="after")
    def one_way_to_end(self):
        if self.end_date and self.installment_count:
            raise ValueError("Pick an end date or a number of instalments, not both")
        if self.end_date and self.end_date < self.start_date:
            raise ValueError("The end date is before the start date")
        return self

    @model_validator(mode="after")
    def weekday_rule_fits(self):
        self.repeat_on = _rule_for(self.interval_unit, self.repeat_on, self.start_date)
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


class SipPreview(Page[PlannedDate]):
    """One page of the purchases up to today, oldest first. Later ones are only counted."""

    frequency: str
    first: PlannedDate  # where the plan starts, which can be still to come
    next_date: date | None  # the first one after today
    quantity: Units | None  # a whole number for a stock or ETF, also when the user typed a fraction
    selected: int  # of the whole plan
    selected_past: int
    past_amount: Rupees  # what the selected past ones cost
    last_past_date: date | None
    last_date: date
    before: date | None  # the planned dates next to this page
    after: date | None
    first_nav_date: date | None
    warning: str | None = None


class AddedDate(BaseModel):
    """A purchase that isn't part of the schedule."""

    date: Date = Field(ge=EARLIEST, le=LATEST)
    amount: OwnAmount | None = None
    nav: OwnNav | None = None
    units: OwnUnits | None = None


class ChangedDate(AddedDate):
    """A planned purchase that the user changed. `sequence` says which one."""

    sequence: int = Field(ge=0, le=100_000)
    selected: bool = True


class SipCreate(SipPlan):
    """The plan, and only what differs from its own schedule."""

    changed: list[ChangedDate] = Field(default=[], max_length=3000)
    added: list[AddedDate] = Field(default=[], max_length=500)
    account_id: AccountId | None = None  # paid from

    @model_validator(mode="after")
    def one_change_per_date(self):
        if len({item.sequence for item in self.changed}) < len(self.changed):
            raise ValueError("Two dates have the same place in the plan")
        return self


class NewSchedule(BaseModel):
    """How often a SIP buys from its next purchase on."""

    next_date: date = Field(le=LATEST)
    interval_count: int = Field(ge=1, le=365)
    interval_unit: IntervalUnit
    repeat_on: RepeatOn = "SAME_DAY"

    @model_validator(mode="after")
    def weekday_rule_fits(self):
        self.repeat_on = _rule_for(self.interval_unit, self.repeat_on, self.next_date)
        return self


class SipChange(BaseModel):
    # A new amount or a new quantity. The one that is given is what counts from then on.
    amount: OwnAmount | None = None
    quantity: OwnUnits | None = None
    schedule: NewSchedule | None = None
    end_date: date | None = Field(default=None, le=LATEST)
    status: Literal["ACTIVE", "PAUSED", "STOPPED"] | None = None
    account_id: AccountId | None = None  # also for past purchases that have none
    # Past purchases get the price of that time too, except where the user typed one
    price_at: PriceAt | None = None
    price_time: TradingTime | None = None

    @model_validator(mode="after")
    def time_fits(self):
        self.price_time = _time_for(self.price_at, self.price_time)
        return self

    @model_validator(mode="after")
    def one_size(self):
        if self.amount is not None and self.quantity is not None:
            raise ValueError("Enter an amount or a quantity, not both")
        return self


class InstallmentValues(BaseModel):
    """Fields that are left out stay as they are. A null NAV or units goes back to the published figures."""

    amount: OwnAmount | None = None
    nav: OwnNav | None = None
    units: OwnUnits | None = None
    skipped: bool | None = None
    failed: bool = False  # the bank didn't pay it, so it is skipped

    @model_validator(mode="after")
    def failed_is_skipped(self):
        if self.failed:
            self.skipped = True
        return self


class InstallmentChange(InstallmentValues):
    date: Date | None = Field(default=None, ge=EARLIEST, le=LATEST)


class InstallmentsChange(InstallmentValues):
    """The same change for many purchases at once."""

    ids: list[InstallmentId] = Field(min_length=1, max_length=3000)


class InstallmentOut(BaseModel):
    id: InstallmentId
    sequence: int  # negative for a purchase outside the current schedule
    date: Date
    amount: Rupees
    # WAITING means the date has passed but its price isn't published yet
    status: Literal["POSTED", "SCHEDULED", "WAITING", "SKIPPED", "FAILED"]
    transaction_id: Ref | None
    nav: Price | None
    nav_is_custom: bool
    units_are_custom: bool
    nav_date: Date | None
    units: Units | None
    is_estimate: bool  # the amount isn't known until the price is


class SipOut(BaseModel):
    id: SipId
    kind: Literal["FUND", "STOCK", "ETF"]
    name: str
    scheme_code: int | None  # of a fund
    symbol: str | None  # of a stock or ETF
    quantity: Units | None  # bought each time. Then the amount is an estimate at the latest price.
    amount: Rupees
    warning: str | None  # the amount no longer buys a whole share
    price_at: PriceAt
    price_time: time | None
    frequency: str
    interval_count: int
    interval_unit: IntervalUnit
    repeat_on: RepeatOn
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
    account_id: AccountId | None
    account_name: str | None


class SipPage(Page[SipOut]):
    any_bought: bool  # in all SIPs, not only on this page


class InstallmentPage(Page[InstallmentOut]):
    """`before` and `after` are the dates next to this page, `first` and `last` those of the whole SIP."""

    before: date | None
    after: date | None
    first: date | None
    last: date | None

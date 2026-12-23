"""Dates in Indian time, because NAVs, markets and SIPs all follow it. Servers often run in UTC."""

from datetime import date, datetime
from zoneinfo import ZoneInfo

from dateutil.relativedelta import relativedelta

INDIA = ZoneInfo("Asia/Kolkata")


def today() -> date:
    return datetime.now(INDIA).date()


def now() -> datetime:
    """The clock in India, to the minute and without its time zone, like the times that are stored."""
    return datetime.now(INDIA).replace(second=0, microsecond=0, tzinfo=None)


def financial_year(day: date) -> date:
    """The 1 April on which the financial year of a day began."""
    return date(day.year - (day.month < 4), 4, 1)


def monthly_on(day: int, after: date) -> date:
    """The next time a day of the month comes round, today included. In a short month that is its last day."""
    this_month = after + relativedelta(day=day)
    return this_month if this_month >= after else after + relativedelta(months=1, day=day)


def in_days(day: date, now: date) -> str:
    """How soon, in words."""
    left = (day - now).days
    return {0: "today", 1: "tomorrow"}.get(left, f"in {left} days")

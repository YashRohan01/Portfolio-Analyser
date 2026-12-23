"""Works out the dates of a plan such as "every 2 weeks from 5 January"."""

from calendar import monthrange
from datetime import date, timedelta

from dateutil.relativedelta import relativedelta

UNITS = ("DAY", "WEEK", "MONTH", "YEAR")

# How a monthly plan picks its day.
SAME_DAY = "SAME_DAY"  # the 5th of each month
SAME_WEEKDAY = "SAME_WEEKDAY"  # the fourth Friday of each month
LAST_WEEKDAY = "LAST_WEEKDAY"  # the last Friday of each month

ORDINALS = ("first", "second", "third", "fourth", "last")


def _week_of_month(day: date) -> int:
    """0 for the first Friday of a month, 3 for the fourth."""
    return (day.day - 1) // 7


def is_last_of_its_weekday(day: date) -> bool:
    return day.day + 7 > monthrange(day.year, day.month)[1]


def _on_weekday(month: date, weekday: int, week: int) -> date:
    """A weekday of a month. Week 4 means the last one, because not every month has a fifth."""
    if week >= 4:
        last = month.replace(day=monthrange(month.year, month.month)[1])
        return last - timedelta(days=(last.weekday() - weekday) % 7)
    first = month.replace(day=1)
    return first + timedelta(days=(weekday - first.weekday()) % 7 + 7 * week)


def occurrence(start: date, count: int, unit: str, index: int, repeat_on: str = SAME_DAY) -> date:
    """Date number `index`, counting from 0.

    Months are always counted from the start, so 31 Jan gives 29 Feb and then 31 Mar, not 29 Mar.
    """
    steps = count * index
    if unit == "DAY":
        return start + timedelta(days=steps)
    if unit == "WEEK":
        return start + timedelta(weeks=steps)
    if unit == "MONTH":
        if repeat_on == SAME_DAY:
            return start + relativedelta(months=steps)
        week = 4 if repeat_on == LAST_WEEKDAY else _week_of_month(start)
        return _on_weekday(start.replace(day=1) + relativedelta(months=steps), start.weekday(), week)
    if unit == "YEAR":
        return start + relativedelta(years=steps)
    raise ValueError(f"Unknown unit {unit}")


def occurrences(
    start: date, count: int, unit: str, until: date, first_index: int = 0, repeat_on: str = SAME_DAY
) -> list[tuple[int, date]]:
    """(index, date) pairs up to and including `until`."""
    result, index = [], first_index
    while (day := occurrence(start, count, unit, index, repeat_on)) <= until:
        result.append((index, day))
        index += 1
    return result


def describe(count: int, unit: str, start: date | None = None, repeat_on: str = SAME_DAY) -> str:
    name = unit.lower()
    words = f"Every {name}" if count == 1 else f"Every {count} {name}s"
    if unit == "WEEK" and start is not None:
        return f"{words} on {start:%A}"
    if unit != "MONTH" or repeat_on == SAME_DAY or start is None:
        return words
    week = 4 if repeat_on == LAST_WEEKDAY else _week_of_month(start)
    return f"{words} on the {ORDINALS[week]} {start:%A}"

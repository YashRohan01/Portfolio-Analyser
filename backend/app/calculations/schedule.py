"""Works out the dates of a plan such as "every 2 weeks from 5 January"."""

from datetime import date, timedelta

from dateutil.relativedelta import relativedelta

UNITS = ("DAY", "WEEK", "MONTH", "YEAR")


def occurrence(start: date, count: int, unit: str, index: int) -> date:
    """Date number `index`, counting from 0.

    Months are always counted from the start, so 31 Jan gives 29 Feb and then 31 Mar, not 29 Mar.
    """
    steps = count * index
    if unit == "DAY":
        return start + timedelta(days=steps)
    if unit == "WEEK":
        return start + timedelta(weeks=steps)
    if unit == "MONTH":
        return start + relativedelta(months=steps)
    if unit == "YEAR":
        return start + relativedelta(years=steps)
    raise ValueError(f"Unknown unit {unit}")


def occurrences(start: date, count: int, unit: str, until: date, first_index: int = 0) -> list[tuple[int, date]]:
    """(index, date) pairs up to and including `until`."""
    result, index = [], first_index
    while (day := occurrence(start, count, unit, index)) <= until:
        result.append((index, day))
        index += 1
    return result


def describe(count: int, unit: str) -> str:
    name = unit.lower()
    return f"Every {name}" if count == 1 else f"Every {count} {name}s"

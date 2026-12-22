"""Picks the dates a graph shows."""

from datetime import date, timedelta


def sample_dates(start: date, end: date, max_points: int = 260, include: set[date] | None = None) -> list[date]:
    """Evenly spaced dates from start to end, both included, plus any that must be shown."""
    if end < start:
        return []
    days = (end - start).days
    step = max(1, -(-days // max_points))
    dates = {start + timedelta(days=offset) for offset in range(0, days, step)} | {start, end}
    return sorted(dates | {day for day in include or () if start <= day <= end})

"""Small builders shared by the tests."""

from datetime import date, timedelta
from decimal import Decimal

from app.core.config import settings

TODAY = date(2024, 1, 31)  # a Wednesday; every test runs on this day


def D(value) -> Decimal:
    return Decimal(str(value))


def write_navs(scheme_code: int, points: dict[str, str]) -> None:
    lines = [f"{scheme_code},{day},{nav}\n" for day, nav in sorted(points.items())]
    (settings.NAV_HISTORY_DIR / f"{scheme_code}.csv").write_text("scheme_code,date,nav\n" + "".join(lines))


def weekday_navs(start: date, end: date, nav=10, step=0) -> dict[str, str]:
    """A NAV for every Monday to Friday, rising by `step` each working day."""
    points, price = {}, D(nav)
    while start <= end:
        if start.weekday() < 5:
            points[start.isoformat()] = str(price)
            price += D(step)
        start += timedelta(days=1)
    return points

"""Fetches a mutual fund's NAV history from mfapi.in."""

from datetime import date, datetime
from decimal import Decimal, InvalidOperation

import requests

from app.core.config import settings
from app.core.errors import SourceUnavailable


def fetch_history(scheme_code: int) -> list[tuple[date, Decimal]]:
    """Every published NAV, or an empty list if mfapi doesn't know the fund."""
    try:
        response = requests.get(f"{settings.MFAPI_BASE_URL}/{scheme_code}", timeout=20)
        if response.status_code == 404:
            return []
        response.raise_for_status()
        rows = response.json().get("data") or []
    except (requests.RequestException, ValueError) as exc:
        raise SourceUnavailable("The NAV source (mfapi.in) is not answering. Try again in a while.") from exc

    points = []
    for row in rows:
        try:
            nav = Decimal(row["nav"])
            day = datetime.strptime(row["date"], "%d-%m-%Y").date()
        except (KeyError, ValueError, InvalidOperation):
            continue
        if nav > 0:  # mfapi reports missing NAVs as 0
            points.append((day, nav))
    return points

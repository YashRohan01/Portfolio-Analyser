"""Reads what AMFI publishes: the list of all mutual funds, and the past NAVs of one fund."""

from datetime import date, timedelta
from decimal import Decimal, InvalidOperation

import requests

from app.calculations.fund_plans import ListedFund
from app.core.config import settings
from app.core.errors import SourceUnavailable

LONGEST_HISTORY = timedelta(days=5 * 365 - 1)  # AMFI refuses to answer for five years or more


def fetch_funds() -> list[ListedFund]:
    try:
        response = requests.get(settings.AMFI_NAV_URL, timeout=60)
        response.raise_for_status()
    except requests.RequestException as exc:
        raise SourceUnavailable("AMFI is not answering. Try again in a while.") from exc
    funds = []
    for line in response.content.decode("utf-8", errors="replace").splitlines():
        parts = [part.strip() for part in line.split(";")]
        if len(parts) != 8:
            continue
        code, payout_isin, reinvest_isin, name, plan, option, nav, _ = parts
        try:
            funds.append(
                ListedFund(int(code), name, plan, option, len(payout_isin) > 1, len(reinvest_isin) > 1, Decimal(nav))
            )
        except (ValueError, InvalidOperation):
            continue  # the heading, or a fund without a NAV
    return funds


def fetch_history(scheme_code: int, start: date, end: date) -> list[tuple[date, Decimal]]:
    """The NAVs of one fund between two dates."""
    if end - start > LONGEST_HISTORY:
        return []  # a fund that closed long ago
    params = {
        "query_type": "historical_period",
        "from_date": start.isoformat(),
        "to_date": end.isoformat(),
        "sd_id": scheme_code,
    }
    try:
        response = requests.get(settings.AMFI_HISTORY_URL, params=params, timeout=20)
        response.raise_for_status()
        # Without any NAVs there is only a message
        groups = (response.json(parse_float=Decimal).get("data") or {}).get("nav_groups") or []
        rows = [row for group in groups for row in group["historical_records"]]
    except (requests.RequestException, ValueError, KeyError, TypeError, AttributeError) as exc:
        raise SourceUnavailable("AMFI is not answering. Try again in a while.") from exc

    points = []
    for row in rows:
        try:
            day, nav = date.fromisoformat(row["date"]), Decimal(row["nav"])
        except (KeyError, TypeError, ValueError, InvalidOperation):
            continue
        if nav > 0:
            points.append((day, nav))
    return points

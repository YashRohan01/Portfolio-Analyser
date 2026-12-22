"""Facts about funds that neither AMFI's NAV file nor the monthly holdings have.

Two open files on GitHub, both under the MIT licence:
- size, smallest amount and launch date of every plan: InertExpert2911/Mutual_Fund_Data
- expense ratios as reported to AMFI: captn3m0/india-mutual-fund-ter-tracker
"""

import csv
import re
from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from io import StringIO

import requests

from app.core.config import settings
from app.core.errors import SourceUnavailable


@dataclass(frozen=True)
class PlanFacts:
    scheme: str
    size: float | None  # crore rupees, of all plans of the scheme together
    size_period: str | None  # the quarter the size is an average of
    minimum: int | None
    launched: date | None


@dataclass(frozen=True)
class ExpenseRatio:
    """Percent of the money in the fund, each year."""

    direct: float | None
    regular: float | None


def _rows(url: str) -> list[dict[str, str]]:
    try:
        response = requests.get(url, timeout=30)
        response.raise_for_status()
        return list(csv.DictReader(StringIO(response.content.decode("utf-8-sig"))))
    except (requests.RequestException, UnicodeDecodeError, csv.Error) as exc:
        raise SourceUnavailable("The source for fund facts is not answering. Try again in a while.") from exc


def _number(text: str | None) -> float | None:
    try:
        value = float((text or "").replace(",", ""))
    except ValueError:
        return None
    return value if 0 < value < 1e9 else None


def _smallest_amount(text: str | None) -> int | None:
    """The first number in texts such as "Rs. 5000/- and in multiples of Re. 1/- thereafter"."""
    found = re.search(r"\d[\d,]*", text or "")
    amount = int(found.group().replace(",", "")) if found else 0
    return amount if amount > 0 else None


def _day(text: str | None) -> date | None:
    try:
        return date.fromisoformat((text or "")[:10])
    except ValueError:
        return None


def fetch_plans() -> dict[int, PlanFacts]:
    """By scheme code."""
    rows = [row for row in _rows(settings.FUND_FACTS_URL) if (row.get("Scheme_Code") or "").isdigit()]
    sizes: dict[str, float] = defaultdict(float)
    for row in rows:
        sizes[row.get("Scheme_Name") or ""] += _number(row.get("Average_AUM_Cr")) or 0
    result = {}
    for row in rows:
        scheme = row.get("Scheme_Name") or ""
        size = sizes[scheme] or None
        result[int(row["Scheme_Code"])] = PlanFacts(
            scheme=scheme,
            size=size,
            size_period=(row.get("AAUM_Quarter") or None) if size else None,
            minimum=_smallest_amount(row.get("Scheme_Min_Amt")),
            launched=_day(row.get("Launch_Date")),
        )
    return result


def fetch_expense_ratios() -> dict[str, ExpenseRatio]:
    """By the name of the scheme, as AMFI lists it."""
    return {
        row["Scheme Name"]: ExpenseRatio(
            direct=_number(row.get("Direct Plan - Total TER (%)")),
            regular=_number(row.get("Regular Plan - Total TER (%)")),
        )
        for row in _rows(settings.EXPENSE_RATIO_URL)
        if row.get("Scheme Name")
    }

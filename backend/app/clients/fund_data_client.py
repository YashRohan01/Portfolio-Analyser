"""Fetches what mutual funds hold.

The data is read every month from the fund houses' own disclosures by Capital Friends (capitalfriends.in),
and is free to use with that credit under CC BY 4.0.
"""

from dataclasses import dataclass
from decimal import Decimal, InvalidOperation

import requests

from app.core.config import settings
from app.core.errors import SourceUnavailable

CREDIT = "Capital Friends"
CREDIT_URL = "https://capitalfriends.in"


@dataclass(frozen=True)
class ListedScheme:
    source_id: str
    mark: str  # changes when the scheme's file changes
    scheme_codes: tuple[int, ...]


@dataclass(frozen=True)
class FundHolding:
    name: str
    isin: str | None
    industry: str | None
    asset: str
    weight: Decimal
    cap: str | None


@dataclass(frozen=True)
class FundPortfolio:
    source_id: str
    name: str
    month: str
    assets: dict[str, float]
    market_cap: dict[str, float]
    source_url: str | None
    holdings: list[FundHolding]


def _get(path: str) -> dict:
    try:
        response = requests.get(f"{settings.FUND_DATA_URL}/{path}", timeout=30)
        response.raise_for_status()
        body = response.json()
    except (requests.RequestException, ValueError) as exc:
        raise SourceUnavailable("The source for fund holdings is not answering. Try again in a while.") from exc
    if not isinstance(body, dict):
        raise SourceUnavailable("The source for fund holdings sent something unexpected.")
    return body


def fetch_catalogue_mark() -> str:
    """Changes when any scheme has something newer."""
    try:
        return str(_get("index.json")["lists"]["schemes"]["v"])
    except (KeyError, TypeError) as exc:
        raise SourceUnavailable("The source for fund holdings sent something unexpected.") from exc


def fetch_catalogue() -> list[ListedScheme]:
    result = []
    for item in _get("latest/schemes.json").get("schemes") or []:
        try:
            codes = tuple(int(code) for code in item.get("amfiCodes") or [])
            result.append(ListedScheme(str(item["id"]), str(item["v"]), codes))
        except (AttributeError, KeyError, TypeError, ValueError):
            continue
    return result


def _percents(values: object) -> dict[str, float]:
    if not isinstance(values, dict):
        return {}
    return {str(key): float(value) for key, value in values.items() if isinstance(value, int | float)}


def fetch_portfolio(source_id: str) -> FundPortfolio:
    body = _get(f"latest/{source_id}.json")
    holdings = []
    for row in body.get("holdings") or []:
        try:
            name, weight = str(row["name"]).strip(), Decimal(str(row["weight"]))
        except (KeyError, TypeError, InvalidOperation):
            continue
        if name and weight.is_finite() and abs(weight) < 10_000:
            holdings.append(
                FundHolding(
                    name=name,
                    isin=row.get("isin") or None,
                    industry=str(row.get("industry") or "").rstrip("# ") or None,  # fund houses mark some with ##
                    asset=str(row.get("asset") or "Other"),
                    weight=weight,
                    cap=row.get("cap") or None,
                )
            )
    # A fund of funds only reports "95% fund units". This is the split of what is inside those.
    inside = body.get("lookThrough")
    split = inside if isinstance(inside, dict) else body
    source_url = str(body.get("source") or "")
    return FundPortfolio(
        source_id=source_id,
        name=str(body.get("name") or source_id),
        month=str(body.get("month") or "")[:7],
        assets=_percents(split.get("assets")),
        market_cap=_percents(split.get("marketCap")),
        source_url=source_url if source_url.startswith(("https://", "http://")) else None,
        holdings=sorted(holdings, key=lambda item: -item.weight),
    )

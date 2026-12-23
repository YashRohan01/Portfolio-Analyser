"""End of day prices, splits and dividends for NSE and BSE shares from Yahoo Finance.

Yahoo has no official API, so everything that depends on its format stays in this file.
"""

import re
import time
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from functools import lru_cache
from urllib.parse import quote

import requests

from app.calculations.order_time import Bar
from app.core.config import settings
from app.core.errors import SourceUnavailable
from app.utils.dates import INDIA

EXCHANGES = {"NSI": "NSE", "BSE": "BSE"}
KINDS = {"EQUITY": "STOCK", "ETF": "ETF"}
ETF_NAME = re.compile(r"\b(?:ETF|BeES)$|\bETF\b", re.IGNORECASE)
MARKET_CLOSED_HOUR = 16  # trading ends at 15:30, leave time for the closing price to settle
EARLIEST = date(1995, 1, 1)
GAPS_WITHIN = timedelta(days=60)  # older gaps in the daily closes are left alone
# How far back Yahoo has prices during the day (60 and 730 days, less a little for time zones)
FIVE_MINUTES_FOR, HOURS_FOR = timedelta(days=58), timedelta(days=727)
KEEP_SECONDS = 300


@dataclass(frozen=True)
class Listing:
    symbol: str
    name: str
    exchange: str
    kind: str
    sector: str | None = None


@dataclass(frozen=True)
class History:
    listing: Listing
    closes: dict[date, Decimal]  # already divided by later splits
    opens: dict[date, Decimal]  # the same. A few days have none.
    splits: dict[date, Decimal]  # new shares per old share
    dividends: dict[date, Decimal]  # rupees per share, already divided by later splits


def _get(path: str, params: dict) -> dict | None:
    """The answer as JSON, or None if Yahoo doesn't know the symbol."""
    try:
        response = requests.get(
            f"{settings.YAHOO_BASE_URL}{path}",
            params=params,
            headers={"User-Agent": "Mozilla/5.0"},  # Yahoo refuses clients that don't look like a browser
            timeout=15,
        )
        if response.status_code == 404:
            return None
        response.raise_for_status()
        return response.json()
    except (requests.RequestException, ValueError) as exc:
        raise SourceUnavailable("Yahoo Finance is not answering. Try again in a few minutes.") from exc


def _kind(quote_type: str | None, name: str) -> str | None:
    """Yahoo calls most Indian ETFs an EQUITY, so their name decides."""
    kind = KINDS.get(quote_type)
    return "ETF" if kind and ETF_NAME.search(name) else kind


def search(text: str) -> list[Listing]:
    """Shares and ETFs on NSE and BSE whose name or symbol matches."""
    answer = _get("/v1/finance/search", {"q": text, "quotesCount": 20, "newsCount": 0, "region": "IN"}) or {}
    return [
        Listing(
            symbol=item["symbol"],
            name=item.get("longname") or item.get("shortname") or item["symbol"],
            exchange=EXCHANGES[item["exchange"]],
            kind=_kind(item["quoteType"], item.get("longname") or item.get("shortname") or ""),
            sector=item.get("sectorDisp") or item.get("sector"),
        )
        for item in answer.get("quotes", [])
        if item.get("symbol") and item.get("exchange") in EXCHANGES and item.get("quoteType") in KINDS
    ]


def _decimal(value: float) -> Decimal:
    """Yahoo sends floats with noise in the last digits, such as 1234.5999755859375."""
    return Decimal(str(round(value, 4)))


def history(symbol: str, since: date | None = None) -> History | None:
    """Daily closes since a date (all of them if empty), or None if there is no such rupee share."""
    result = _chart(symbol, since)
    if result is None:
        return None
    meta = result.get("meta") or {}
    name = meta.get("longName") or meta.get("shortName") or symbol
    exchange, kind = EXCHANGES.get(meta.get("exchangeName")), _kind(meta.get("instrumentType"), name)
    if exchange is None or kind is None or meta.get("currency") != "INR":
        return None
    events = result.get("events") or {}
    late_closes, late_opens = _missing_prices(symbol, result)
    return History(
        listing=Listing(symbol, name, exchange, kind),
        closes=_closes(result) | late_closes,
        opens=late_opens | _opens(result),
        splits={
            _day_of(item["date"]): Decimal(str(item["numerator"])) / Decimal(str(item["denominator"]))
            for item in (events.get("splits") or {}).values()
            if item.get("numerator") and item.get("denominator") and item["numerator"] != item["denominator"]
        },
        dividends={
            _day_of(item["date"]): Decimal(str(round(item["amount"], 6)))
            for item in (events.get("dividends") or {}).values()
            if item.get("amount") and item["amount"] > 0
        },
    )


def _chart(symbol: str, since: date | None, interval: str = "1d") -> dict | None:
    start = datetime.combine(since or EARLIEST, datetime.min.time(), tzinfo=UTC)
    params = {
        "period1": int(start.timestamp()),
        "period2": int(time.time()) + 86_400,
        "interval": interval,
        "events": "div,splits",
    }
    answer = _get(f"/v8/finance/chart/{quote(symbol, safe='')}", params)
    results = ((answer or {}).get("chart") or {}).get("result")
    return results[0] if results else None


def _day_of(timestamp: int) -> date:
    return datetime.fromtimestamp(timestamp, INDIA).date()


def _quotes(result: dict, field: str = "close") -> list[tuple[date, float | None]]:
    """Each finished day with its price, which can be empty. Hourly charts have several per day, oldest first."""
    last_day = _last_finished_day()
    quotes = ((result.get("indicators") or {}).get("quote") or [{}])[0].get(field) or []
    days = [(_day_of(at), close) for at, close in zip(result.get("timestamp") or [], quotes, strict=False)]
    return [(day, close) for day, close in days if day <= last_day]


def _closes(result: dict) -> dict[date, Decimal]:
    return {day: _decimal(close) for day, close in _quotes(result) if close and close > 0}


def _opens(result: dict) -> dict[date, Decimal]:
    """The first price of each day, also when there are several."""
    return {day: _decimal(price) for day, price in reversed(_quotes(result, "open")) if price and price > 0}


def _missing_prices(symbol: str, result: dict) -> tuple[dict[date, Decimal], dict[date, Decimal]]:
    """The last and first traded prices of recent days whose close Yahoo left empty.

    The daily chart can stay empty for days while the hourly one already has the prices. The last trade can differ
    a little from the official close, which replaces it once Yahoo has it.
    """
    known = _closes(result)
    since = _last_finished_day() - GAPS_WITHIN
    missing = {day for day, _ in _quotes(result) if day >= since and day not in known}
    if not missing:
        return {}, {}
    try:
        hourly = _chart(symbol, min(missing), interval="1h")
    except SourceUnavailable:
        return {}, {}
    closes, opens = _closes(hourly or {}), _opens(hourly or {})
    return {day: closes[day] for day in missing & closes.keys()}, {day: opens[day] for day in missing & opens.keys()}


def during_the_day(symbol: str) -> dict[date, list[Bar]]:
    """What a share cost every five minutes in the last two months, and every hour in the two years before.

    That includes today while the market is open. Yahoo keeps no older ones. They are already divided by later splits.
    """
    return _during_the_day(symbol, int(time.time() / KEEP_SECONDS))


@lru_cache(maxsize=32)
def _during_the_day(symbol: str, _moment: int) -> dict[date, list[Bar]]:
    """The pages of one list of purchases ask for the same prices again and again."""
    now = datetime.now(INDIA).date()
    days: dict[date, list[Bar]] = {}
    for interval, back in (("1h", HOURS_FOR), ("5m", FIVE_MINUTES_FOR)):
        result = _chart(symbol, now - back, interval) or {}
        quotes = ((result.get("indicators") or {}).get("quote") or [{}])[0]
        columns = [quotes.get(name) or [] for name in ("open", "low", "high")]
        found: dict[date, list[Bar]] = {}
        for at, *prices in zip(result.get("timestamp") or [], *columns, strict=False):
            if all(price and price > 0 for price in prices):
                moment = datetime.fromtimestamp(at, INDIA)
                found.setdefault(moment.date(), []).append(Bar(moment.time(), *map(_decimal, prices)))
        days |= found  # the finer ones win
    return days


def _last_finished_day() -> date:
    """While the market is open, today's price is still moving, so it is left out."""
    now = datetime.now(INDIA)
    return now.date() if now.hour >= MARKET_CLOSED_HOUR else now.date() - timedelta(days=1)


def world_closes(symbol: str, since: date | None = None) -> dict[date, Decimal]:
    """Daily closes of a metal, a coin or the dollar, in its own currency."""
    result = _chart(symbol, since)
    return _closes(result) if result else {}


@dataclass(frozen=True)
class YearlyResult:
    """What a company reported for one financial year, in rupees."""

    ends: date
    figures: dict[str, float]


# Yahoo leaves some of these empty, so revenue is looked for under two names
YEARLY = {
    "annualTotalRevenue": "revenue",
    "annualOperatingRevenue": "revenue",
    "annualNetIncome": "profit",
    "annualStockholdersEquity": "equity",
    "annualTotalDebt": "debt",
    "annualOrdinarySharesNumber": "shares",
}


def yearly_results(symbol: str) -> list[YearlyResult]:
    """The last few financial years, oldest first. Empty for ETFs."""
    answer = _get(
        f"/ws/fundamentals-timeseries/v1/finance/timeseries/{quote(symbol, safe='')}",
        {
            "symbol": symbol,
            "type": ",".join(YEARLY),
            "period1": int(datetime.combine(EARLIEST, datetime.min.time(), tzinfo=UTC).timestamp()),
            "period2": int(time.time()),
        },
    )
    years: dict[date, dict[str, float]] = {}
    for series in ((answer or {}).get("timeseries") or {}).get("result") or []:
        for kind, name in YEARLY.items():
            for item in series.get(kind) or []:
                # Some companies report in dollars. Mixed with a price in rupees that would be wrong.
                if item and (name == "shares" or item.get("currencyCode") == "INR"):
                    figures = years.setdefault(date.fromisoformat(item["asOfDate"]), {})
                    figures.setdefault(name, float(item["reportedValue"]["raw"]))
    return [YearlyResult(ends, figures) for ends, figures in sorted(years.items())]

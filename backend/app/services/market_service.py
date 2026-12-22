"""The parts of a fund's page and a stock's page that work the same way for both."""

from datetime import date, timedelta
from decimal import Decimal

from app.calculations import market
from app.calculations.price_series import PriceSeries
from app.core.errors import InvalidRequest
from app.schemas.market import ChangeOut, PriceHistory, PricePoint, RatiosOut, WhatIfOut
from app.services import nav_service
from app.services.benchmark_service import BENCHMARKS


def price_history(prices: PriceSeries, since: date | None, until: date | None) -> PriceHistory:
    if since and until and since > until:
        raise InvalidRequest("The first day of the period is after the last one")
    shown = market.points(prices, since, until)
    result = PriceHistory(points=[PricePoint(date=day, price=float(price)) for day, price in shown])
    if len(shown) > 1:
        whole = market.changes(PriceSeries([shown[0], shown[-1]]))[-1]
        result.change, result.yearly = whole.ratio, whole.yearly
    return result


def _index_prices(key: str, since: date | None) -> PriceSeries:
    """The index fund that goes back far enough, or else the first one."""
    found = PriceSeries([])
    for scheme_code in BENCHMARKS[key].scheme_codes:
        prices = nav_service.history_or_empty(scheme_code)
        if prices and since and prices.first_date <= since:
            return prices
        found = found or prices
    return found


def figures(prices: PriceSeries, index: str | None) -> dict:
    """The fields of MarketDetail."""
    year = [price for _, price in market.points(prices, _year_before(prices), limit=400)]
    index_prices = _index_prices(index, prices.first_date) if index and prices else PriceSeries([])
    risk = market.risk(prices, index_prices)
    return {
        "price": prices.prices[-1] if prices else None,
        "price_date": prices.last_date,
        "changes": [ChangeOut.model_validate(item) for item in market.changes(prices)],
        "year_high": max(year, default=None),
        "year_low": min(year, default=None),
        "risk": RatiosOut.model_validate(risk) if risk else None,
        "compared_with": BENCHMARKS[index].name if index and index_prices else None,
        "index_changes": [ChangeOut.model_validate(item) for item in market.changes(index_prices)],
    }


def _year_before(prices: PriceSeries) -> date | None:
    return prices.last_date - timedelta(days=365) if prices else None


def what_if(prices: PriceSeries, amount: Decimal, years: int, monthly: bool) -> WhatIfOut:
    found = market.what_if(prices, amount, years, monthly)
    if found is None:
        raise InvalidRequest(f"There are no prices from {years} {'year' if years == 1 else 'years'} ago")
    return WhatIfOut.model_validate(found)

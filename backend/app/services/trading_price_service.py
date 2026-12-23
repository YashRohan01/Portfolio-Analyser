"""What a stock or ETF cost at the opening, the close or a time in between."""

from dataclasses import dataclass
from datetime import date, datetime, time
from decimal import Decimal

from sqlalchemy.orm import Session

from app.calculations.corporate_actions import split_factor
from app.calculations.price_series import PriceSeries
from app.clients import yahoo_client
from app.core.errors import SourceUnavailable
from app.models import Stocks
from app.schemas.price_time import PriceAt, PriceTime
from app.services import stock_price_service
from app.utils.dates import INDIA

MIDDAY = time(12, 20)  # halfway between the opening at 09:15 and the close at 15:30


@dataclass(frozen=True)
class TradedAt:
    """Prices at one time of day, in the shares of that day, so they match a contract note."""

    prices: PriceSeries
    instead: dict[date, PriceAt]  # the days without a price at that time, and which one is used


def at_time(db: Session, stock: Stocks, when: PriceTime) -> TradedAt:
    """The price of each day at that time.

    Yahoo keeps the prices during the day for two years. Before that, the opening or closing price is used,
    whichever is nearer to the time.
    """
    if when.at != "CLOSE":
        _need_opens(db, stock)
    timed = yahoo_client.during_the_day(stock.symbol) if when.at == "CUSTOM" else {}
    fallback = when.at if when.at != "CUSTOM" else "OPEN" if when.time < MIDDAY else "CLOSE"
    market = stock_price_service.load(db, [stock.id])[stock.id]
    points, instead = [], {}
    for day, close in zip(market.prices.dates, market.prices.prices, strict=True):
        if day in timed:
            price = _nearest(timed[day], when.time)
        else:
            opening = market.opens.get(day) if fallback == "OPEN" else None
            price, used = (close, "CLOSE") if opening is None else (opening, "OPEN")
            if used != when.at:
                instead[day] = used
        points.append((day, price * split_factor(market.splits, day)))
    return TradedAt(PriceSeries(points), instead)


def _need_opens(db: Session, stock: Stocks) -> None:
    """A stock from before opening prices were kept gets them the first time they are asked for."""
    if not stock.has_opens:
        stock_price_service.refresh(db, stock)
        db.commit()
    if not stock.has_opens:
        raise SourceUnavailable("Yahoo Finance has no opening prices right now. Try again in a few minutes.")


def today_so_far(stock: Stocks, when: PriceTime) -> Decimal | None:
    """Today's price before the day is over. None if that time hasn't come yet."""
    now = datetime.now(INDIA)
    if when.at == "CLOSE" or when.at == "CUSTOM" and when.time > now.time():
        return None
    prices = yahoo_client.during_the_day(stock.symbol).get(now.date())
    if not prices:
        return None
    return prices[0][1] if when.at == "OPEN" else _nearest(prices, when.time)


def _nearest(prices: list[tuple[time, Decimal]], wanted: time) -> Decimal:
    return min(prices, key=lambda item: abs(_minutes(item[0]) - _minutes(wanted)))[1]


def _minutes(at: time) -> int:
    return at.hour * 60 + at.minute

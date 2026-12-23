"""Finds the time at which somebody's orders for a stock or ETF run."""

from sqlalchemy.orm import Session

from app.calculations import order_time
from app.calculations.corporate_actions import split_factor
from app.calculations.order_time import Bar, Order
from app.clients import yahoo_client
from app.core.errors import InvalidRequest
from app.schemas.stocks import OrderTimeIn, OrderTimeOut, PastOrderOut, TimeWindow
from app.services import stock_price_service

SHOWN = 3
FEWEST = 3


def find(db: Session, details: OrderTimeIn) -> OrderTimeOut:
    stock = stock_price_service.get_or_add(db, details.symbol)
    days = yahoo_client.during_the_day(stock.symbol)
    if not days and not details.skip_unknown:
        raise InvalidRequest(f"There are no prices during the day for {stock.name}. Pick a time yourself.")
    splits = stock_price_service.load(db, [stock.id])[stock.id].splits
    orders = []
    for item in sorted(details.orders, key=lambda order: order.on):
        if item.on not in days and details.skip_unknown:
            continue
        if item.on < min(days):
            raise InvalidRequest(f"Prices during the day go back to {min(days):%d %b %Y}. Pick a later date.")
        if item.on not in days:
            raise InvalidRequest(f"There are no prices for {item.on:%d %b %Y}. Pick a day the market was open.")
        factor = split_factor(splits, item.on)
        bars = [Bar(bar.at, bar.open * factor, bar.low * factor, bar.high * factor) for bar in days[item.on]]
        orders.append(Order(item.on, item.price, bars))
    windows = order_time.find(orders)[:SHOWN] if len(orders) >= FEWEST else []
    return OrderTimeOut(
        times=[
            TimeWindow(time=window.time, since=window.since, until=window.until, fits=window.fits) for window in windows
        ],
        orders=[
            PastOrderOut(on=item.on, price=item.price, low=item.low, high=item.high, was_reached=item.was_reached)
            for item in orders
        ],
    )

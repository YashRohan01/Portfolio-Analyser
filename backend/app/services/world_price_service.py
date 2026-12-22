"""World prices of metals and coins in rupees, kept in our own database.

Yahoo gives them in dollars per ounce, pound or coin. Only the change matters here, because the price per
gram that the user paid sets the level. That also keeps import duty and local taxes in the estimate.
"""

import logging
from collections import defaultdict
from collections.abc import Iterable
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.calculations.price_series import PriceSeries
from app.clients import yahoo_client
from app.core.errors import AppError
from app.models import WorldPrices

log = logging.getLogger(__name__)

DOLLAR = "INR=X"  # rupees per dollar
OVERLAP = timedelta(days=5)
BATCH = 5000


def _refresh(db: Session, symbol: str) -> None:
    last = db.scalar(select(func.max(WorldPrices.price_date)).where(WorldPrices.symbol == symbol))
    closes = yahoo_client.world_closes(symbol, since=last - OVERLAP if last else None)
    rows = [{"symbol": symbol, "price_date": day, "close": close} for day, close in closes.items()]
    for start in range(0, len(rows), BATCH):
        statement = insert(WorldPrices).values(rows[start : start + BATCH])
        db.execute(
            statement.on_conflict_do_update(
                index_elements=["symbol", "price_date"], set_={"close": statement.excluded.close}
            )
        )
    db.commit()


def refresh(db: Session, symbols: Iterable[str]) -> None:
    """Fetch the newest prices. Without them the last known price stays, so a failure is only logged."""
    for symbol in symbols:
        try:
            _refresh(db, symbol)
        except AppError as exc:
            db.rollback()
            log.warning("No world price for %s: %s", symbol, exc.message)


def ensure(db: Session, symbol: str) -> None:
    """Fetch the history the first time somebody adds this metal or coin."""
    known = set(db.scalars(select(WorldPrices.symbol).where(WorldPrices.symbol.in_([symbol, DOLLAR])).distinct()))
    refresh(db, [item for item in (symbol, DOLLAR) if item not in known])


def refresh_used(db: Session) -> None:
    """For the daily job."""
    refresh(db, db.scalars(select(WorldPrices.symbol).distinct()).all())


def load(db: Session, symbols: Iterable[str]) -> dict[str, PriceSeries]:
    """Each symbol in rupees."""
    wanted = set(symbols)
    if not wanted:
        return {}
    points: dict[str, list[tuple[date, Decimal]]] = defaultdict(list)
    query = select(WorldPrices.symbol, WorldPrices.price_date, WorldPrices.close)
    for symbol, day, close in db.execute(query.where(WorldPrices.symbol.in_([*wanted, DOLLAR]))):
        points[symbol].append((day, close))
    dollar = PriceSeries(points[DOLLAR])
    return {
        symbol: PriceSeries(
            (day, close * rupees[1]) for day, close in points[symbol] if (rupees := dollar.on_or_before(day))
        )
        for symbol in wanted
    }

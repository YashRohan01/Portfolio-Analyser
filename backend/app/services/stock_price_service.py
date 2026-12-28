"""Keeps the stocks people trade, with their daily prices, splits and dividends, in our own database."""

import logging
from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

from sqlalchemy import delete, func, select, union
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.calculations.price_series import PriceSeries
from app.clients import yahoo_client
from app.core.errors import AppError, NotFound
from app.db.session import MARKET
from app.models import SIPS, StockEvents, StockPrices, Stocks, StockTransactions
from app.services import kept_answers, kept_reads

log = logging.getLogger(__name__)

ASK_AGAIN = timedelta(hours=3)
OVERLAP = timedelta(days=10)  # fetched again each time, to notice corrections and new splits
TOLERANCE = Decimal("0.02")
BATCH = 2000


@dataclass
class MarketData:
    prices: PriceSeries
    splits: dict[date, Decimal] = field(default_factory=dict)
    dividends: dict[date, Decimal] = field(default_factory=dict)
    opens: dict[date, Decimal] = field(default_factory=dict)  # a few days have none


def find(db: Session, symbol: str) -> Stocks | None:
    return db.scalar(select(Stocks).where(Stocks.symbol == symbol))


def get_or_add(db: Session, symbol: str) -> Stocks:
    """The stock with its prices. The first time somebody uses it, everything is fetched from Yahoo."""
    stock = find(db, symbol)
    if stock is not None:
        return stock
    history = yahoo_client.history(symbol)
    if history is None or not history.closes:
        raise NotFound(f"No NSE or BSE share or ETF called {symbol} was found")
    db.execute(
        insert(Stocks)
        .values(
            symbol=symbol,
            name=history.listing.name,
            exchange=history.listing.exchange,
            kind=history.listing.kind,
            sector=_sector(symbol),
        )
        .on_conflict_do_nothing()  # somebody else may have added it a moment ago
    )
    stock = find(db, symbol)
    _save(db, stock, history)
    stock.has_opens = True
    db.commit()
    return stock


def _sector(symbol: str) -> str | None:
    """Only the search knows the sector. A stock without one still works."""
    try:
        return next((item.sector for item in yahoo_client.search(symbol) if item.symbol == symbol), None)
    except AppError:
        return None


def _forget(db: Session, stock: Stocks) -> None:
    db.info.get(MARKET, {}).pop(stock.id, None)


def _save(db: Session, stock: Stocks, history: yahoo_client.History) -> None:
    _forget(db, stock)
    rows = [
        {"stock_id": stock.id, "price_date": day, "close": close, "open": history.opens.get(day)}
        for day, close in history.closes.items()
    ]
    for start in range(0, len(rows), BATCH):
        statement = insert(StockPrices).values(rows[start : start + BATCH])
        db.execute(
            statement.on_conflict_do_update(
                index_elements=["stock_id", "price_date"],
                set_={
                    "close": statement.excluded.close,
                    "open": func.coalesce(statement.excluded.open, StockPrices.open),
                },
            )
        )
    events = [
        {"stock_id": stock.id, "ex_date": day, "kind": kind, "value": value}
        for kind, found in (("SPLIT", history.splits), ("DIVIDEND", history.dividends))
        for day, value in found.items()
    ]
    if events:
        statement = insert(StockEvents).values(events)
        db.execute(
            statement.on_conflict_do_update(
                index_elements=["stock_id", "ex_date", "kind"], set_={"value": statement.excluded.value}
            )
        )
    stock.checked_at = datetime.now(UTC)
    kept_answers.prices_changed()


def refresh(db: Session, stock: Stocks) -> bool:
    """Add the newest prices. The caller commits. Returns whether there was anything newer.

    A new split changes every older price, so then the whole history is fetched again. So it is for a
    stock from before opening prices were kept.
    """
    last = db.scalar(select(func.max(StockPrices.price_date)).where(StockPrices.stock_id == stock.id))
    is_whole = last is None or not stock.has_opens
    history = yahoo_client.history(stock.symbol, since=None if is_whole else last - OVERLAP)
    if history is None or not history.closes:
        return False
    if last and _older_prices_changed(db, stock, history):
        history = yahoo_client.history(stock.symbol)
        if history is None or not history.closes:
            return False
        db.execute(delete(StockPrices).where(StockPrices.stock_id == stock.id))
        db.execute(delete(StockEvents).where(StockEvents.stock_id == stock.id))
    _save(db, stock, history)
    stock.has_opens = True
    return last is None or max(history.closes) > last


def catch_up(db: Session, stock: Stocks, until: date) -> None:
    """Fetch newer prices if a day is missing, at most once every few hours. The saved ones still do without."""
    last = load(db, [stock.id])[stock.id].prices.last_date
    if last and last >= until or stock.checked_at and datetime.now(UTC) - stock.checked_at < ASK_AGAIN:
        return
    try:
        refresh(db, stock)
        db.commit()
    except AppError as exc:
        db.rollback()
        _forget(db, stock)
        log.warning("No new price for %s: %s", stock.symbol, exc.message)


def _older_prices_changed(db: Session, stock: Stocks, history: yahoo_client.History) -> bool:
    known_splits = set(
        db.scalars(select(StockEvents.ex_date).where(StockEvents.stock_id == stock.id, StockEvents.kind == "SPLIT"))
    )
    if set(history.splits) - known_splits:
        return True
    saved = db.execute(
        select(StockPrices.price_date, StockPrices.close).where(
            StockPrices.stock_id == stock.id, StockPrices.price_date.in_(history.closes)
        )
    )
    return any(abs(history.closes[day] - close) > close * TOLERANCE for day, close in saved)


def refresh_traded(db: Session) -> int:
    """For the daily job: update every stock that somebody has traded or has a SIP in."""
    updated = 0
    used = union(select(StockTransactions.stock_id), select(SIPS.stock_id).where(SIPS.stock_id.is_not(None)))
    for stock_id in db.scalars(used).all():
        stock = db.get(Stocks, stock_id)
        try:
            updated += refresh(db, stock)
            db.commit()
        except AppError as exc:
            db.rollback()
            log.warning("No new price for stock %s: %s", stock_id, exc.message)
    return updated


def load(db: Session, stock_ids: Iterable[int]) -> dict[int, MarketData]:
    """Prices and events of several stocks. A request reads each stock once, however often it asks."""
    ids = set(stock_ids)
    kept = db.info.get(MARKET, {})
    found = {stock_id: kept[stock_id] for stock_id in ids if stock_id in kept}
    fresh = kept_reads.for_everybody(db, "stocks", ids - found.keys(), lambda missing: _read(db, missing))
    if MARKET in db.info:
        kept.update(fresh)
    return found | fresh


def latest_close(db: Session, stock_id: int) -> Decimal | None:
    if stock_id in (kept := db.info.get(MARKET, {})):
        prices = kept[stock_id].prices
        return prices.prices[-1] if prices else None
    newest = select(StockPrices.close).where(StockPrices.stock_id == stock_id)
    return db.scalar(newest.order_by(StockPrices.price_date.desc()).limit(1))


def _read(db: Session, ids: set[int]) -> dict[int, MarketData]:
    """In two queries."""
    points, opens, splits, dividends = defaultdict(list), defaultdict(dict), defaultdict(dict), defaultdict(dict)
    if ids:
        prices = select(StockPrices.stock_id, StockPrices.price_date, StockPrices.close, StockPrices.open)
        for stock_id, day, close, opening in db.execute(prices.where(StockPrices.stock_id.in_(ids))):
            points[stock_id].append((day, close))
            if opening is not None:
                opens[stock_id][day] = opening
        for event in db.scalars(select(StockEvents).where(StockEvents.stock_id.in_(ids))):
            (splits if event.kind == "SPLIT" else dividends)[event.stock_id][event.ex_date] = event.value
    return {
        stock_id: MarketData(PriceSeries(points[stock_id]), splits[stock_id], dividends[stock_id], opens[stock_id])
        for stock_id in ids
    }

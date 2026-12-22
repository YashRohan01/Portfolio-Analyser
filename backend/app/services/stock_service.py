"""Stock and ETF trades, and the holdings worked out from them."""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.calculations.corporate_actions import Dividend, dividends_received, split_factor
from app.calculations.holding_history import HoldingHistory
from app.calculations.ledger import Ledger, NotEnoughUnits, Trade, replay
from app.calculations.price_series import PriceSeries
from app.core.errors import Conflict, InvalidRequest, NotFound
from app.models import Stocks, StockTransactions
from app.schemas.stocks import (
    DividendOut,
    SplitOut,
    StockHoldingOut,
    StockQuote,
    StockTransactionIn,
    StockTransactionOut,
    StockTransactionPage,
)
from app.services import account_service, stock_price_service
from app.services.contracts import AccountMovement, CashFlow, Position, Snapshot
from app.services.lots import open_lots, sales
from app.services.stock_price_service import MarketData
from app.services.transaction_service import lock_user
from app.utils.dates import today

ASSET_TYPE = "STOCK"
ZERO = Decimal(0)


def _amount(txn: StockTransactions) -> Decimal:
    """Money paid for a buy, or received from a sale, after charges."""
    traded = txn.quantity * txn.price
    return traded + txn.charges if txn.txn_type == "BUY" else traded - txn.charges


# ---------- Holdings ----------


@dataclass
class Holding:
    ledger: Ledger
    prices: PriceSeries
    dividends: list[Dividend]

    @property
    def income(self) -> Decimal:
        return sum((item.amount for item in self.dividends), ZERO)

    @property
    def price(self) -> tuple[date | None, Decimal]:
        return self.prices.on_or_before(today()) or (None, self.ledger.average_cost)


def _replay(transactions: list[StockTransactions], splits: dict[date, Decimal]) -> Ledger:
    """Every trade in today's shares, so units from before and after a split can be added up."""
    return replay(
        Trade(t.id, t.txn_type, t.trade_date, t.quantity * split_factor(splits, t.trade_date), _amount(t))
        for t in transactions
    )


def _holding(transactions: list[StockTransactions], market: MarketData) -> Holding:
    ledger = _replay(transactions, market.splits)
    # Trade prices fill the days without a closing price
    known = [(t.trade_date, t.price / split_factor(market.splits, t.trade_date)) for t in transactions]
    return Holding(ledger, market.prices.with_points(known), dividends_received(ledger, market.dividends, today()))


def positions(db: Session, user_id: int) -> list[Position]:
    rows = db.execute(
        select(StockTransactions, Stocks)
        .join(Stocks, Stocks.id == StockTransactions.stock_id)
        .where(StockTransactions.user_id == user_id)
        .order_by(Stocks.name)
    )
    by_stock: dict[int, tuple[Stocks, list[StockTransactions]]] = {}
    for txn, stock in rows:
        by_stock.setdefault(stock.id, (stock, []))[1].append(txn)
    market = stock_price_service.load(db, by_stock)
    return [_position(stock, transactions, market[stock.id]) for stock, transactions in by_stock.values()]


def _position(stock: Stocks, transactions: list[StockTransactions], market: MarketData) -> Position:
    holding = _holding(transactions, market)
    history = HoldingHistory(holding.ledger, holding.prices)
    price_date, price = holding.price
    return Position(
        asset_type=ASSET_TYPE,
        ref=stock.symbol,
        name=stock.name,
        invested=holding.ledger.cost,
        value=holding.ledger.units * price,
        realised=holding.ledger.realised,
        income=holding.income,
        units=holding.ledger.units,
        price=price,
        price_date=price_date,
        flows=[
            *(CashFlow(t.trade_date, _amount(t) if t.txn_type == "BUY" else -_amount(t)) for t in transactions),
            *(CashFlow(item.on, -item.amount) for item in holding.dividends),
        ],
        snapshot_on=lambda day: Snapshot(*history.on(day)),
        groups={
            "category": "ETFs" if stock.kind == "ETF" else (stock.sector or "Stocks"),
            "issuer": stock.name,
        },
    )


def _of_stock(db: Session, user_id: int, stock_id: int) -> list[StockTransactions]:
    return list(
        db.scalars(
            select(StockTransactions).where(
                StockTransactions.user_id == user_id, StockTransactions.stock_id == stock_id
            )
        )
    )


def detail(db: Session, user_id: int, symbol: str) -> StockHoldingOut:
    stock = stock_price_service.find(db, symbol)
    transactions = _of_stock(db, user_id, stock.id) if stock else []
    if not transactions:
        raise NotFound("You don't hold this stock")
    market = stock_price_service.load(db, [stock.id])[stock.id]
    holding = _holding(transactions, market)
    ledger, (price_date, price) = holding.ledger, holding.price
    first = min(t.trade_date for t in transactions)
    return StockHoldingOut(
        symbol=stock.symbol,
        name=stock.name,
        exchange=stock.exchange,
        kind=stock.kind,
        units=ledger.units,
        invested=ledger.cost,
        average_cost=ledger.average_cost,
        price=price,
        price_date=price_date,
        value=ledger.units * price,
        unrealised_gain=ledger.units * price - ledger.cost,
        realised_gain=ledger.realised,
        dividend_total=holding.income,
        dividends=[
            DividendOut(on=item.on, per_share=item.per_share, shares=item.shares, amount=item.amount)
            for item in reversed(holding.dividends)
        ],
        splits=[SplitOut(on=day, ratio=ratio) for day, ratio in sorted(market.splits.items()) if day > first],
        open_lots=open_lots(ledger, price),
        sales=sales(ledger),
    )


def movements(db: Session, user_id: int) -> list[AccountMovement]:
    """Trades, and dividends into the account of the latest trade before them."""
    result = []
    by_stock: dict[int, tuple[Stocks, list[StockTransactions]]] = {}
    rows = db.execute(
        select(StockTransactions, Stocks)
        .join(Stocks, Stocks.id == StockTransactions.stock_id)
        .where(StockTransactions.user_id == user_id)
        .order_by(StockTransactions.trade_date, StockTransactions.id)
    )
    for txn, stock in rows:
        by_stock.setdefault(stock.id, (stock, []))[1].append(txn)
    linked = {key: item for key, item in by_stock.items() if any(txn.account_id for txn in item[1])}
    market = stock_price_service.load(db, linked)
    for key, (stock, transactions) in linked.items():

        def move(account_id: int, on: date, amount: Decimal, label: str, order: int, stock: Stocks = stock) -> None:
            result.append(AccountMovement(account_id, on, amount, label, ASSET_TYPE, stock.symbol, order))

        for txn in transactions:
            if txn.account_id is not None:
                is_buy = txn.txn_type == "BUY"
                amount = -_amount(txn) if is_buy else _amount(txn)
                move(txn.account_id, txn.trade_date, amount, f"{'Bought' if is_buy else 'Sold'} {stock.name}", txn.id)
        for item in _holding(transactions, market[key]).dividends:
            into = [txn.account_id for txn in transactions if txn.account_id is not None and txn.trade_date <= item.on]
            if into:
                move(into[-1], item.on, item.amount, f"Dividend from {stock.name}", 0)
    return result


# ---------- Trades ----------


def quote(db: Session, symbol: str, on: date) -> StockQuote:
    """The close on a day, or the last one before it. Undoes later splits to match a contract note."""
    stock = stock_price_service.get_or_add(db, symbol)
    market = stock_price_service.load(db, [stock.id])[stock.id]
    found = market.prices.on_or_before(on)
    if found is None:
        raise InvalidRequest(f"{stock.name} has prices from {market.prices.first_date:%d %b %Y} on. Pick a later date.")
    day, close = found
    return StockQuote(price=close * split_factor(market.splits, day), price_date=day)


def _count(shares: Decimal) -> str:
    return f"{shares:.3f}".rstrip("0").rstrip(".")


def _check(db: Session, user_id: int, stock_id: int) -> None:
    """Refuse a change that would sell more shares than were held on some day."""
    db.flush()
    splits = stock_price_service.load(db, [stock_id])[stock_id].splits
    try:
        _replay(_of_stock(db, user_id, stock_id), splits)
    except NotEnoughUnits as exc:
        raise Conflict(
            f"This would leave the sale on {exc.on:%d %b %Y} short: it sells {_count(exc.wanted)} shares, "
            f"but only {_count(exc.held)} are held by then."
        ) from exc


def _get(db: Session, user_id: int, transaction_id: int) -> StockTransactions:
    txn = db.get(StockTransactions, transaction_id)
    if txn is None or txn.user_id != user_id:
        raise NotFound("Transaction not found")
    return txn


def _out(txn: StockTransactions, stock: Stocks) -> StockTransactionOut:
    return StockTransactionOut(
        id=txn.id,
        symbol=stock.symbol,
        name=stock.name,
        txn_type=txn.txn_type,
        trade_date=txn.trade_date,
        quantity=txn.quantity,
        price=txn.price,
        charges=txn.charges,
        amount=_amount(txn),
        account_id=txn.account_id,
    )


def _fill(txn: StockTransactions, details: StockTransactionIn, stock: Stocks) -> None:
    txn.stock_id = stock.id
    for name in ("txn_type", "trade_date", "quantity", "price", "charges"):
        setattr(txn, name, getattr(details, name))
    if "account_id" in details.model_fields_set:
        txn.account_id = details.account_id


def add(db: Session, user_id: int, details: StockTransactionIn) -> StockTransactionOut:
    account_service.check_link(db, user_id, details.account_id)
    stock = stock_price_service.get_or_add(db, details.symbol)
    txn = StockTransactions(user_id=user_id)
    _fill(txn, details, stock)
    lock_user(db, user_id)
    db.add(txn)
    _check(db, user_id, stock.id)
    db.commit()
    return _out(txn, stock)


def change(db: Session, user_id: int, transaction_id: int, details: StockTransactionIn) -> StockTransactionOut:
    before = _get(db, user_id, transaction_id)  # refuse before asking Yahoo about a new symbol
    account_service.check_link(db, user_id, details.account_id, before.account_id)
    stock = stock_price_service.get_or_add(db, details.symbol)
    lock_user(db, user_id)
    txn = _get(db, user_id, transaction_id)
    before = txn.stock_id
    _fill(txn, details, stock)
    for stock_id in {before, stock.id}:
        _check(db, user_id, stock_id)
    db.commit()
    return _out(txn, stock)


def delete(db: Session, user_id: int, transaction_id: int) -> None:
    lock_user(db, user_id)
    txn = _get(db, user_id, transaction_id)
    db.delete(txn)
    _check(db, user_id, txn.stock_id)
    db.commit()


def list_page(
    db: Session, user_id: int, symbol: str | None = None, limit: int = 100, offset: int = 0
) -> StockTransactionPage:
    conditions = [StockTransactions.user_id == user_id]
    if symbol is not None:
        conditions.append(Stocks.symbol == symbol)
    joined = select(StockTransactions, Stocks).join(Stocks, Stocks.id == StockTransactions.stock_id).where(*conditions)
    total = db.scalar(select(func.count()).select_from(joined.subquery()))
    rows = db.execute(
        joined.order_by(StockTransactions.trade_date.desc(), StockTransactions.id.desc()).limit(limit).offset(offset)
    )
    return StockTransactionPage(total=total, items=[_out(txn, stock) for txn, stock in rows])

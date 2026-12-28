"""Stock and ETF trades, and the holdings worked out from them."""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from sqlalchemy import Select, case, func, select, update
from sqlalchemy.orm import Session

from app.calculations.corporate_actions import Dividend, dividends_received, split_factor
from app.calculations.holding_history import HoldingHistory
from app.calculations.ledger import Ledger, NotEnoughUnits, Trade, replay
from app.calculations.parting import part
from app.calculations.price_series import PriceSeries
from app.core.errors import Conflict, InvalidRequest, NotFound
from app.models import Accounts, SipInstallments, Stocks, StockTransactions
from app.schemas.ids import RowId
from app.schemas.in_the_way import InTheWay
from app.schemas.narrowing import Narrowing
from app.schemas.pages import PageRequest
from app.schemas.price_time import AT_CLOSE, PriceTime
from app.schemas.stocks import (
    DividendOut,
    StockHoldingOut,
    StockQuote,
    StockTransactionIn,
    StockTransactionOut,
    StockTransactionPage,
)
from app.services import account_service, narrowing_service, stock_price_service, trading_price_service
from app.services.contracts import AccountMovement, CashFlow, Position, Snapshot
from app.services.kept_reads import kept_assets
from app.services.lots import open_lots, sales
from app.services.stock_price_service import MarketData
from app.services.transaction_service import lock_user
from app.utils.dates import today

ASSET_TYPE = "STOCK"
ETFS = "ETFs"  # the category of every ETF
ZERO = Decimal(0)


def amount_of(txn: StockTransactions) -> Decimal:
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


def trades_of(transactions: list[StockTransactions], splits: dict[date, Decimal]) -> list[Trade]:
    """Every trade in today's shares, so units from before and after a split can be added up."""
    return [
        Trade(t.id, t.txn_type, t.trade_date, t.quantity * split_factor(splits, t.trade_date), amount_of(t))
        for t in transactions
    ]


def _replay(transactions: list[StockTransactions], splits: dict[date, Decimal]) -> Ledger:
    return replay(trades_of(transactions, splits))


def _prices(transactions: list[StockTransactions], market: MarketData) -> PriceSeries:
    """Trade prices fill the days without a closing price."""
    known = [(t.trade_date, t.price / split_factor(market.splits, t.trade_date)) for t in transactions]
    return market.prices.with_points(known)


def _held(trades: list[Trade], prices: PriceSeries, market: MarketData) -> Holding:
    ledger = replay(trades)
    return Holding(ledger, prices, dividends_received(ledger, market.dividends, today()))


def _holding(transactions: list[StockTransactions], market: MarketData) -> Holding:
    return _held(trades_of(transactions, market.splits), _prices(transactions, market), market)


@kept_assets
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
    return [build_position(stock, transactions, market[stock.id]) for stock, transactions in by_stock.values()]


def build_position(stock: Stocks, transactions: list[StockTransactions], market: MarketData) -> Position:
    return _position(stock, trades_of(transactions, market.splits), _prices(transactions, market), market)


def _position(stock: Stocks, trades: list[Trade], prices: PriceSeries, market: MarketData) -> Position:
    holding = _held(trades, prices, market)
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
            *(CashFlow(t.on, t.amount if t.kind == "BUY" else -t.amount) for t in trades),
            *(CashFlow(item.on, -item.amount) for item in holding.dividends),
        ],
        snapshot_on=lambda day: Snapshot(*history.on(day)),
        groups={
            "category": ETFS if stock.kind == "ETF" else (stock.sector or "Stocks"),
            "issuer": stock.name,
        },
        parted=lambda level_of: {
            level: _position(stock, some, prices, market) for level, some in part(trades, level_of).items()
        },
    )


def transactions_in(db: Session, user_id: int, stock_id: int) -> list[StockTransactions]:
    return list(
        db.scalars(
            select(StockTransactions).where(
                StockTransactions.user_id == user_id, StockTransactions.stock_id == stock_id
            )
        )
    )


def of_stock(db: Session, user_id: int, stock_id: int) -> Holding:
    """Everything the user has in one stock or ETF, whichever way it was bought. Empty if they have nothing."""
    return _holding(transactions_in(db, user_id, stock_id), stock_price_service.load(db, [stock_id])[stock_id])


def detail(db: Session, user_id: int, symbol: str) -> StockHoldingOut:
    stock = stock_price_service.find(db, symbol)
    transactions = transactions_in(db, user_id, stock.id) if stock else []
    if not transactions:
        raise NotFound("You don't hold this stock")
    market = stock_price_service.load(db, [stock.id])[stock.id]
    holding = _holding(transactions, market)
    ledger, (price_date, price) = holding.ledger, holding.price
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
        open_lots=open_lots(ledger, price, StockTransactions.__tablename__),
        sales=sales(ledger, StockTransactions.__tablename__),
    )


@kept_assets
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

        def move(
            account_id: int,
            on: date,
            amount: Decimal,
            label: str,
            order: int,
            is_recurring: bool = False,
            trade: tuple[str, int, str] | None = None,
            stock: Stocks = stock,
        ) -> None:
            result.append(
                AccountMovement(
                    account_id,
                    on,
                    amount,
                    label,
                    ASSET_TYPE,
                    stock.symbol,
                    order,
                    is_recurring=is_recurring,
                    trade=trade,
                )
            )

        for txn in transactions:
            if txn.account_id is not None:
                is_buy = txn.txn_type == "BUY"
                amount = -amount_of(txn) if is_buy else amount_of(txn)
                what = "SIP in" if txn.sip_id else "Bought" if is_buy else "Sold"
                label, trade = f"{what} {stock.name}", (StockTransactions.__tablename__, txn.id, _tab(stock))
                move(txn.account_id, txn.trade_date, amount, label, txn.id, txn.sip_id is not None, trade)
        for item in _holding(transactions, market[key]).dividends:
            into = [txn.account_id for txn in transactions if txn.account_id is not None and txn.trade_date <= item.on]
            if into:
                move(into[-1], item.on, item.amount, f"Dividend from {stock.name}", 0)
    return result


# ---------- Trades ----------


def quote(db: Session, symbol: str, on: date, when: PriceTime = AT_CLOSE) -> StockQuote:
    """The price on a day, or the last one before it. Undoes later splits to match a contract note."""
    stock = stock_price_service.get_or_add(db, symbol)
    traded = trading_price_service.at_time(db, stock, when)
    if on == today() != traded.prices.last_date and (price := trading_price_service.today_so_far(stock, when)):
        return StockQuote(price=price, price_date=on, price_at=when.at)
    found = traded.prices.on_or_before(on)
    if found is None:
        raise InvalidRequest(f"{stock.name} has prices from {traded.prices.first_date:%d %b %Y} on. Pick a later date.")
    day, price = found
    return StockQuote(price=price, price_date=day, price_at=traded.instead.get(day, when.at))


def _tab(stock: Stocks) -> str:
    """Where the transactions page lists its trades."""
    return "etfs" if stock.kind == "ETF" else "stocks"


def _count(shares: Decimal) -> str:
    return f"{shares:.3f}".rstrip("0").rstrip(".")


def check_sales(db: Session, user_id: int, stock_id: int) -> None:
    """Refuse a change that would sell more shares than were held on some day."""
    db.flush()
    splits = stock_price_service.load(db, [stock_id])[stock_id].splits
    try:
        _replay(transactions_in(db, user_id, stock_id), splits)
    except NotEnoughUnits as exc:
        kind = _tab(db.get(Stocks, stock_id))
        raise Conflict(
            f"This would leave the sale on {exc.on:%d %b %Y} short: it sells {_count(exc.wanted)} shares, "
            f"but only {_count(exc.held)} are held by then.",
            InTheWay(
                id=RowId.of(StockTransactions.__tablename__, exc.trade_id),
                kind=kind,
                on=exc.on,
            ),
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
        amount=amount_of(txn),
        account_id=txn.account_id,
        sip_id=txn.sip_id,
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
    check_sales(db, user_id, stock.id)
    db.commit()
    return _out(txn, stock)


def change(db: Session, user_id: int, transaction_id: int, details: StockTransactionIn) -> StockTransactionOut:
    before = _get(db, user_id, transaction_id)  # refuse before asking Yahoo about a new symbol
    account_service.check_link(db, user_id, details.account_id, before.account_id)
    stock = stock_price_service.get_or_add(db, details.symbol)
    lock_user(db, user_id)
    txn = _get(db, user_id, transaction_id)
    if txn.sip_id is not None and (stock.id, details.txn_type) != (txn.stock_id, "BUY"):
        raise InvalidRequest("This purchase belongs to a SIP, so it has to stay a purchase of the same stock")
    before = txn.stock_id
    _fill(txn, details, stock)
    if txn.sip_id is not None:
        _tell_sip(db, txn)
    for stock_id in {before, stock.id}:
        check_sales(db, user_id, stock_id)
    db.commit()
    return _out(txn, stock)


def _tell_sip(db: Session, txn: StockTransactions) -> None:
    """Keep the SIP's own record in step, so a later change there doesn't undo this one."""
    item = db.scalar(select(SipInstallments).where(SipInstallments.stock_transaction_id == txn.id))
    if item is not None:
        item.amount, item.custom_nav, item.custom_units = amount_of(txn), txn.price, txn.quantity
        taken = select(SipInstallments.id).where(
            SipInstallments.sip_id == item.sip_id,
            SipInstallments.purchase_date == txn.trade_date,
            SipInstallments.id != item.id,
        )
        if db.scalar(taken) is None:
            item.purchase_date = txn.trade_date


def delete(db: Session, user_id: int, transaction_id: int) -> None:
    lock_user(db, user_id)
    txn = _get(db, user_id, transaction_id)
    # Without this, the SIP would buy it again on its next run.
    db.execute(update(SipInstallments).where(SipInstallments.stock_transaction_id == txn.id).values(status="SKIPPED"))
    db.delete(txn)
    check_sales(db, user_id, txn.stock_id)
    db.commit()


def _found(user_id: int, asked: Narrowing) -> Select:
    """The user's trades that fit what every tab of the transactions page is narrowed down to."""
    is_buy = StockTransactions.txn_type == "BUY"
    traded = StockTransactions.quantity * StockTransactions.price
    return (
        select(StockTransactions, Stocks)
        .join(Stocks, Stocks.id == StockTransactions.stock_id)
        .outerjoin(Accounts, Accounts.id == StockTransactions.account_id)
        .where(
            StockTransactions.user_id == user_id,
            *narrowing_service.conditions(
                asked,
                texts=[
                    Stocks.name,
                    Stocks.symbol,
                    Stocks.sector,
                    Accounts.name,
                    case(
                        (is_buy & StockTransactions.sip_id.is_not(None), "SIP purchase"),
                        (is_buy, "Bought"),
                        else_="Sold",
                    ),
                ],
                # As in amount_of, rounded to what the page shows
                amount=func.round(
                    case((is_buy, traded + StockTransactions.charges), else_=traded - StockTransactions.charges), 2
                ),
                on=StockTransactions.trade_date,
                accounts=[StockTransactions.account_id],
            ),
        )
    )


def count(user_id: int, asked: Narrowing, kind: str) -> Select:
    found = _found(user_id, asked).where(Stocks.kind == kind)
    return select(func.count()).select_from(found.with_only_columns(StockTransactions.id).subquery())


def list_page(
    db: Session,
    user_id: int,
    paging: PageRequest,
    asked: Narrowing,
    symbol: str | None = None,
    kind: str | None = None,
    txn_type: str | None = None,
) -> StockTransactionPage:
    found = _found(user_id, asked)
    if symbol is not None:
        found = found.where(Stocks.symbol == symbol)
    if kind is not None:
        found = found.where(Stocks.kind == kind)
    if txn_type is not None:
        found = found.where(StockTransactions.txn_type == txn_type)
    total = db.scalar(select(func.count()).select_from(found.with_only_columns(StockTransactions.id).subquery()))
    rows = db.execute(
        found.order_by(StockTransactions.trade_date.desc(), StockTransactions.id.desc())
        .limit(paging.limit)
        .offset(paging.offset)
    )
    return StockTransactionPage(total=total, items=[_out(txn, stock) for txn, stock in rows])

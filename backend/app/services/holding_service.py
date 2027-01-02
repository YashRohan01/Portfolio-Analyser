"""Mutual fund holdings: worked out from transactions."""

from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.calculations.holding_history import HoldingHistory
from app.calculations.ledger import ZERO, Ledger, NotEnoughUnits, Trade, replay
from app.calculations.parting import part
from app.calculations.price_series import PriceSeries
from app.core.errors import Conflict, NotFound
from app.models import Holdings, Mutual_Funds, Transactions
from app.schemas.holdings import FundHoldingOut
from app.schemas.ids import RowId
from app.schemas.in_the_way import InTheWay
from app.services import nav_service
from app.services.contracts import CashFlow, Position, Snapshot, Traded
from app.services.kept_reads import kept_assets
from app.services.lots import open_lots, sales
from app.utils.dates import today

ASSET_TYPE = "MUTUAL_FUND"


@dataclass
class Holding:
    ledger: Ledger
    prices: PriceSeries

    @property
    def price(self) -> tuple[date | None, Decimal]:
        return self.prices.on_or_before(today()) or (None, self.ledger.average_cost)


def _effective_date(txn: Transactions) -> date:
    """The day the units were really bought or sold."""
    return txn.nav_date or txn.txn_date


def trades_of(transactions: list[Transactions]) -> list[Trade]:
    return [Trade(t.id, t.txn_type, _effective_date(t), t.units, t.invested) for t in transactions]


def transactions_in(db: Session, user_id: int, scheme_code: int) -> list[Transactions]:
    return list(
        db.scalars(select(Transactions).where(Transactions.user_id == user_id, Transactions.scheme_code == scheme_code))
    )


def rebuild(db: Session, user_id: int, scheme_code: int) -> Ledger:
    """Recalculate one holdings row from its transactions. The caller commits.

    Raises Conflict if a sale would exceed what was held on its date, whatever change caused it.
    """
    db.flush()
    transactions = transactions_in(db, user_id, scheme_code)
    try:
        ledger = replay(trades_of(transactions))
    except NotEnoughUnits as exc:
        sale = next(txn for txn in transactions if txn.id == exc.trade_id)
        raise Conflict(
            f"This would leave the sale on {exc.on:%d %b %Y} short: it sells {exc.wanted:f} units, "
            f"but only {exc.held:f} are held by then.",
            InTheWay(id=RowId.of(Transactions.__tablename__, sale.id), kind="funds", on=sale.txn_date),
        ) from exc
    holding = db.scalar(select(Holdings).where(Holdings.user_id == user_id, Holdings.scheme_code == scheme_code))
    if holding is None:
        holding = Holdings(user_id=user_id, scheme_code=scheme_code)
        db.add(holding)
    holding.total_units = ledger.units
    holding.invested_amount = ledger.cost
    holding.avg_nav = ledger.average_cost
    return ledger


def _prices(fund: Mutual_Funds, transactions: list[Transactions]) -> PriceSeries:
    """NAV history, topped up with the NAVs we already know from the database."""
    known = [(_effective_date(t), t.nav) for t in transactions]
    if fund.latest_nav and fund.latest_nav_date:
        known.append((fund.latest_nav_date, fund.latest_nav))
    return nav_service.history_or_empty(fund.scheme_code).with_points(known)


@kept_assets
def positions(db: Session, user_id: int) -> list[Position]:
    rows = db.execute(
        select(Transactions, Mutual_Funds)
        .join(Mutual_Funds, Mutual_Funds.scheme_code == Transactions.scheme_code)
        .where(Transactions.user_id == user_id)
        .order_by(Mutual_Funds.scheme_name)
    )
    by_fund: dict[int, tuple[Mutual_Funds, list[Transactions]]] = {}
    for txn, fund in rows:
        by_fund.setdefault(fund.scheme_code, (fund, []))[1].append(txn)
    return [build_position(fund, transactions) for fund, transactions in by_fund.values()]


def build_position(fund: Mutual_Funds, transactions: list[Transactions]) -> Position:
    return _position(fund, trades_of(transactions), _prices(fund, transactions))


def _traded(trades: list[Trade]) -> Traded:
    bought, sold = ([t for t in trades if (t.kind == "BUY") == is_buy] for is_buy in (True, False))
    return Traded(
        units_bought=sum((t.units for t in bought), ZERO),
        bought=sum((t.amount for t in bought), ZERO),
        units_sold=sum((t.units for t in sold), ZERO),
        sold=sum((t.amount for t in sold), ZERO),
    )


def _position(fund: Mutual_Funds, trades: list[Trade], prices: PriceSeries) -> Position:
    holding = Holding(replay(trades), prices)
    ledger, (price_date, price) = holding.ledger, holding.price
    history = HoldingHistory(ledger, holding.prices)
    return Position(
        asset_type=ASSET_TYPE,
        ref=str(fund.scheme_code),
        name=fund.full_name,
        invested=ledger.cost,
        value=ledger.units * price,
        realised=ledger.realised,
        units=ledger.units,
        price=price,
        price_date=price_date,
        price_before=holding.prices.on_or_before(price_date - timedelta(days=1)) if price_date else None,
        flows=[CashFlow(t.on, t.amount if t.kind == "BUY" else -t.amount) for t in trades],
        snapshot_on=lambda day: Snapshot(*history.on(day)),
        traded=_traded(trades),
        groups={
            "category": fund.category or "Not classified",
            "issuer": fund.fund_house or "Not known",
            "scheme_code": str(fund.scheme_code),
        },
        parted=lambda level_of: {
            level: _position(fund, some, prices) for level, some in part(trades, level_of).items()
        },
    )


def _holding(fund: Mutual_Funds, transactions: list[Transactions]) -> Holding:
    return Holding(replay(trades_of(transactions)), _prices(fund, transactions))


def of_fund(db: Session, user_id: int, fund: Mutual_Funds) -> Holding:
    """Everything the user has in one fund, whichever way it was bought. Empty if they have nothing."""
    return _holding(fund, transactions_in(db, user_id, fund.scheme_code))


def detail(db: Session, user_id: int, scheme_code: int) -> FundHoldingOut:
    """One fund with every open lot and every sale matched to the purchases it came from."""
    transactions = transactions_in(db, user_id, scheme_code)
    if not transactions:
        raise NotFound("You don't hold this fund")
    fund = db.get(Mutual_Funds, scheme_code)
    holding = _holding(fund, transactions)
    ledger, (price_date, price) = holding.ledger, holding.price
    return FundHoldingOut(
        scheme_code=scheme_code,
        scheme_name=fund.full_name,
        units=ledger.units,
        invested=ledger.cost,
        average_cost=ledger.average_cost,
        price=price,
        price_date=price_date,
        value=ledger.units * price,
        unrealised_gain=ledger.units * price - ledger.cost,
        realised_gain=ledger.realised,
        open_lots=open_lots(ledger, price, Transactions.__tablename__),
        sales=sales(ledger, Transactions.__tablename__),
    )

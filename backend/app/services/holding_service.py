"""Mutual fund holdings: worked out from transactions."""

from datetime import date
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.calculations import returns
from app.calculations.holding_history import HoldingHistory
from app.calculations.ledger import Ledger, NotEnoughUnits, Trade, replay
from app.calculations.price_series import PriceSeries
from app.core.errors import Conflict, NotFound
from app.models import Holdings, Mutual_Funds, Transactions
from app.schemas.holdings import FundHoldingOut, OpenLotOut, SaleOut, SalePartOut
from app.services import nav_service
from app.services.contracts import CashFlow, Position, Snapshot
from app.utils.dates import today

ASSET_TYPE = "MUTUAL_FUND"


def _effective_date(txn: Transactions) -> date:
    """The day the units were really bought or sold."""
    return txn.nav_date or txn.txn_date


def _trades(transactions: list[Transactions]) -> list[Trade]:
    return [Trade(t.id, t.txn_type, _effective_date(t), t.units, t.amount) for t in transactions]


def _transactions(db: Session, user_id: int, scheme_code: int) -> list[Transactions]:
    return list(
        db.scalars(select(Transactions).where(Transactions.user_id == user_id, Transactions.scheme_code == scheme_code))
    )


def rebuild(db: Session, user_id: int, scheme_code: int) -> Ledger:
    """Recalculate one holdings row from its transactions. The caller commits.

    Raises Conflict if a sale would exceed what was held on its date, whatever change caused it.
    """
    db.flush()
    try:
        ledger = replay(_trades(_transactions(db, user_id, scheme_code)))
    except NotEnoughUnits as exc:
        raise Conflict(
            f"This would leave the sale on {exc.on:%d %b %Y} short: it sells {exc.wanted:f} units, "
            f"but only {exc.held:f} are held by then."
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
    ledger = replay(_trades(transactions))
    prices = _prices(fund, transactions)
    history = HoldingHistory(ledger, prices)
    price_date, price = prices.on_or_before(today()) or (None, ledger.average_cost)
    return Position(
        asset_type=ASSET_TYPE,
        ref=str(fund.scheme_code),
        name=fund.scheme_name or f"Scheme {fund.scheme_code}",
        invested=ledger.cost,
        value=ledger.units * price,
        realised=ledger.realised,
        units=ledger.units,
        price=price,
        price_date=price_date,
        flows=[CashFlow(_effective_date(t), t.amount if t.txn_type == "BUY" else -t.amount) for t in transactions],
        snapshot_on=lambda day: Snapshot(*history.on(day)),
        groups={
            "category": fund.category or "Not classified",
            "issuer": fund.fund_house or "Not known",
            "scheme_code": str(fund.scheme_code),
        },
    )


def detail(db: Session, user_id: int, scheme_code: int) -> FundHoldingOut:
    """One fund with every open lot and every sale matched to the purchases it came from."""
    transactions = _transactions(db, user_id, scheme_code)
    if not transactions:
        raise NotFound("You don't hold this fund")
    fund = db.get(Mutual_Funds, scheme_code)
    ledger = replay(_trades(transactions))
    price_date, price = _prices(fund, transactions).on_or_before(today()) or (None, ledger.average_cost)
    return FundHoldingOut(
        scheme_code=scheme_code,
        scheme_name=fund.scheme_name,
        units=ledger.units,
        invested=ledger.cost,
        average_cost=ledger.average_cost,
        price=price,
        price_date=price_date,
        value=ledger.units * price,
        unrealised_gain=ledger.units * price - ledger.cost,
        realised_gain=ledger.realised,
        open_lots=open_lots(ledger, price),
        sales=sales(ledger),
    )


def open_lots(ledger: Ledger, price: Decimal) -> list[OpenLotOut]:
    total_gain = sum((lot.units_left * (price - lot.price) for lot in ledger.open_lots), Decimal(0))
    result = []
    for lot in ledger.open_lots:
        held_days = (today() - lot.bought_on).days
        gain = lot.units_left * (price - lot.price)
        result.append(
            OpenLotOut(
                transaction_id=lot.trade_id,
                bought_on=lot.bought_on,
                held_days=held_days,
                units_bought=lot.units_bought,
                units_left=lot.units_left,
                buy_price=lot.price,
                value=lot.units_left * price,
                gain=gain,
                gain_per_unit=price - lot.price,
                share_of_gain=gain / total_gain if total_gain > 0 else None,
                yearly_return=returns.yearly_return(float(lot.price), float(price), held_days),
            )
        )
    return result


def sales(ledger: Ledger) -> list[SaleOut]:
    return [
        SaleOut(
            transaction_id=sale.trade_id,
            sold_on=sale.sold_on,
            units=sale.units,
            amount=sale.amount,
            average_cost_gain=sale.average_cost_gain,
            parts=[
                SalePartOut(
                    bought_on=part.bought_on,
                    held_days=part.held_days,
                    units=part.units,
                    buy_price=part.buy_price,
                    sell_price=part.sell_price,
                    gain=part.gain,
                    gain_per_unit=part.gain_per_unit,
                    yearly_return=returns.yearly_return(float(part.buy_price), float(part.sell_price), part.held_days),
                )
                for part in sale.parts
            ],
        )
        for sale in reversed(ledger.sales)
    ]

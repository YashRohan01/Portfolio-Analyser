"""Deleting everything the user has of one fund, stock or ETF: its purchases, its sales and the SIPs that buy it.

The SIPs go too, because a running one would buy it all again.
"""

from dataclasses import dataclass

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core.errors import NotFound
from app.models import SIPS, GoalLinks, Goals, SipInstallments, StockTransactions, Transactions
from app.schemas.holdings import HoldingContents
from app.services import holding_service, stock_price_service
from app.services.transaction_service import lock_user


@dataclass(frozen=True)
class _Asset:
    trades: type[Transactions] | type[StockTransactions]
    column: str  # what points at it, in every table
    number: int

    def rows(self, table, user_id: int):
        return table.user_id == user_id, getattr(table, self.column) == self.number


def _stock(db: Session, symbol: str) -> _Asset:
    stock = stock_price_service.find(db, symbol)
    if stock is None:
        raise NotFound("You don't hold this stock")
    return _Asset(StockTransactions, "stock_id", stock.id)


def _contents(db: Session, user_id: int, asset: _Asset) -> HoldingContents:
    is_buy = asset.trades.txn_type == "BUY"
    bought, sold = db.execute(
        select(func.count().filter(is_buy), func.count().filter(~is_buy)).where(*asset.rows(asset.trades, user_id))
    ).one()
    sips = db.scalar(select(func.count(SIPS.id)).where(*asset.rows(SIPS, user_id)))
    if not bought + sold + sips:
        raise NotFound("You have nothing of this any more. Reload the page.")
    return HoldingContents(purchases=bought, sales=sold, sips=sips)


def fund_contents(db: Session, user_id: int, scheme_code: int) -> HoldingContents:
    return _contents(db, user_id, _Asset(Transactions, "scheme_code", scheme_code))


def stock_contents(db: Session, user_id: int, symbol: str) -> HoldingContents:
    return _contents(db, user_id, _stock(db, symbol))


def _remove(db: Session, user_id: int, asset: _Asset) -> None:
    lock_user(db, user_id)
    _contents(db, user_id, asset)
    sips = select(SIPS.id).where(*asset.rows(SIPS, user_id))
    goals = select(Goals.id).where(Goals.user_id == user_id)
    counts_for = getattr(GoalLinks, asset.column) == asset.number
    db.execute(delete(SipInstallments).where(SipInstallments.sip_id.in_(sips)))
    db.execute(delete(asset.trades).where(*asset.rows(asset.trades, user_id)))
    db.execute(delete(SIPS).where(*asset.rows(SIPS, user_id)))
    db.execute(delete(GoalLinks).where(counts_for, GoalLinks.goal_id.in_(goals)))


def remove_fund(db: Session, user_id: int, scheme_code: int) -> None:
    _remove(db, user_id, _Asset(Transactions, "scheme_code", scheme_code))
    holding_service.rebuild(db, user_id, scheme_code)
    db.commit()


def remove_stock(db: Session, user_id: int, symbol: str) -> None:
    _remove(db, user_id, _stock(db, symbol))
    db.commit()

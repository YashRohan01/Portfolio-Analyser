"""Adding, changing and deleting mutual fund transactions."""

from decimal import Decimal

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.errors import InvalidRequest, NotFound
from app.models import Mutual_Funds, SipInstallments, Transactions, Users
from app.schemas.transactions import TransactionIn, TransactionOut, TransactionPage
from app.services import fund_service, holding_service, nav_service

CENT = Decimal("0.01")
UNIT = Decimal("0.000001")


def lock_user(db: Session, user_id: int) -> None:
    """Make one user's changes wait for each other, so two sales can't both spend the same units."""
    db.execute(select(Users.id).where(Users.id == user_id).with_for_update())


def _fill(txn: Transactions, details: TransactionIn) -> None:
    nav_date, nav = nav_service.nav_for_purchase(details.scheme_code, details.txn_date)
    amount = details.amount or (details.units * nav).quantize(CENT)
    units = details.units or (amount / nav).quantize(UNIT)
    if amount <= 0 or units <= 0:
        raise InvalidRequest("The amount is too small to buy or sell any units")
    txn.scheme_code = details.scheme_code
    txn.txn_type = details.txn_type
    txn.txn_date = details.txn_date
    txn.nav_date = nav_date
    txn.nav = nav
    txn.amount = amount
    txn.units = units


def _get(db: Session, user_id: int, transaction_id: int) -> Transactions:
    txn = db.get(Transactions, transaction_id)
    if txn is None or txn.user_id != user_id:  # don't reveal that somebody else's exists
        raise NotFound("Transaction not found")
    return txn


def _out(txn: Transactions, scheme_name: str | None) -> TransactionOut:
    values = {name: getattr(txn, name) for name in TransactionOut.model_fields if name != "scheme_name"}
    return TransactionOut(scheme_name=scheme_name, **values)


def add(db: Session, user_id: int, details: TransactionIn, sip_id: int | None = None) -> TransactionOut:
    fund = fund_service.get(db, details.scheme_code)
    txn = Transactions(user_id=user_id, sip_id=sip_id)
    _fill(txn, details)
    lock_user(db, user_id)
    db.add(txn)
    holding_service.rebuild(db, user_id, txn.scheme_code)
    db.commit()
    return _out(txn, fund.scheme_name)


def change(db: Session, user_id: int, transaction_id: int, details: TransactionIn) -> TransactionOut:
    txn = _get(db, user_id, transaction_id)
    if txn.sip_id is not None and (details.scheme_code, details.txn_type) != (txn.scheme_code, "BUY"):
        raise InvalidRequest("This purchase belongs to a SIP, so it has to stay a purchase of the same fund")
    fund = fund_service.get(db, details.scheme_code)
    old_scheme = txn.scheme_code
    _fill(txn, details)
    lock_user(db, user_id)
    for scheme_code in {old_scheme, txn.scheme_code}:
        holding_service.rebuild(db, user_id, scheme_code)
    db.commit()
    return _out(txn, fund.scheme_name)


def delete(db: Session, user_id: int, transaction_id: int) -> None:
    txn = _get(db, user_id, transaction_id)
    lock_user(db, user_id)
    # Without this, the SIP would buy it again on its next run.
    db.execute(update(SipInstallments).where(SipInstallments.transaction_id == txn.id).values(status="SKIPPED"))
    db.delete(txn)
    holding_service.rebuild(db, user_id, txn.scheme_code)
    db.commit()


def list_page(
    db: Session,
    user_id: int,
    scheme_code: int | None = None,
    sip_id: int | None = None,
    limit: int = 100,
    offset: int = 0,
) -> TransactionPage:
    conditions = [Transactions.user_id == user_id]
    if scheme_code is not None:
        conditions.append(Transactions.scheme_code == scheme_code)
    if sip_id is not None:
        conditions.append(Transactions.sip_id == sip_id)
    total = db.scalar(select(func.count(Transactions.id)).where(*conditions))
    rows = db.execute(
        select(Transactions, Mutual_Funds.scheme_name)
        .join(Mutual_Funds, Mutual_Funds.scheme_code == Transactions.scheme_code)
        .where(*conditions)
        .order_by(Transactions.txn_date.desc(), Transactions.id.desc())
        .limit(limit)
        .offset(offset)
    )
    return TransactionPage(total=total, items=[_out(txn, name) for txn, name in rows])

"""Adding, changing and deleting mutual fund transactions."""

from decimal import Decimal

from sqlalchemy import Select, case, func, select, update
from sqlalchemy.orm import Session

from app.calculations import entry_load, stamp_duty
from app.core.errors import AppError, InvalidRequest, NotFound
from app.models import SIPS, Accounts, Mutual_Funds, SipInstallments, Transactions, Users
from app.schemas.narrowing import Narrowing
from app.schemas.pages import PageRequest
from app.schemas.transactions import TransactionIn, TransactionOut, TransactionPage
from app.services import account_service, fund_service, holding_service, narrowing_service, nav_service
from app.services.contracts import AccountMovement
from app.services.kept_reads import kept_assets

CENT = Decimal("0.01")
UNIT = Decimal("0.000001")


def lock_user(db: Session, user_id: int) -> None:
    """Make one user's changes wait for each other, so two sales can't both spend the same units."""
    db.execute(select(Users.id).where(Users.id == user_id).with_for_update())


def _fill(txn: Transactions, details: TransactionIn, load: Decimal | None = None) -> None:
    """`load` is the entry load of the SIP that the purchase belongs to."""
    try:
        nav_date, nav = nav_service.nav_for_purchase(details.scheme_code, details.txn_date)
    except AppError:
        if details.nav is None:
            raise
        nav_date, nav = details.txn_date, details.nav  # a price of your own needs no published NAV
    nav = details.nav or nav
    paid = details.nav or entry_load.price_with(load, nav, nav_date)
    amount = details.amount or (details.units * paid).quantize(CENT)
    charges = Decimal(0)
    if details.txn_type == "BUY":
        charges = amount - details.invested if details.invested else stamp_duty.within(amount, nav_date)
    units = details.units or ((amount - charges) / paid).quantize(UNIT)
    if amount <= 0 or units <= 0:
        raise InvalidRequest("The amount is too small to buy or sell any units")
    txn.scheme_code = details.scheme_code
    txn.txn_type = details.txn_type
    txn.txn_date = details.txn_date
    txn.nav_date = nav_date
    txn.nav = nav
    txn.nav_is_custom = details.nav is not None
    txn.amount = amount
    txn.charges = charges
    txn.units = units
    if "account_id" in details.model_fields_set:
        txn.account_id = details.account_id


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
    account_service.check_link(db, user_id, details.account_id)
    txn = Transactions(user_id=user_id, sip_id=sip_id)
    _fill(txn, details)
    lock_user(db, user_id)
    db.add(txn)
    holding_service.rebuild(db, user_id, txn.scheme_code)
    db.commit()
    return _out(txn, fund.full_name)


def change(db: Session, user_id: int, transaction_id: int, details: TransactionIn) -> TransactionOut:
    txn = _get(db, user_id, transaction_id)
    if txn.sip_id is not None and (details.scheme_code, details.txn_type) != (txn.scheme_code, "BUY"):
        raise InvalidRequest("This purchase belongs to a SIP, so it has to stay a purchase of the same fund")
    account_service.check_link(db, user_id, details.account_id, txn.account_id)
    fund = fund_service.get(db, details.scheme_code)
    old_scheme = txn.scheme_code
    _fill(txn, details, load=db.get(SIPS, txn.sip_id).entry_load if txn.sip_id is not None else None)
    lock_user(db, user_id)
    if txn.sip_id is not None:
        _tell_sip(db, txn, details)
    for scheme_code in {old_scheme, txn.scheme_code}:
        holding_service.rebuild(db, user_id, scheme_code)
    db.commit()
    return _out(txn, fund.full_name)


def _tell_sip(db: Session, txn: Transactions, details: TransactionIn) -> None:
    """Keep the SIP's own record in step, so a later change there doesn't undo this one."""
    item = db.scalar(select(SipInstallments).where(SipInstallments.transaction_id == txn.id))
    if item is None:
        return
    item.amount, item.custom_invested = txn.amount, details.invested
    item.custom_nav, item.custom_units = details.nav, details.units
    taken = select(SipInstallments.id).where(
        SipInstallments.sip_id == item.sip_id,
        SipInstallments.purchase_date == txn.txn_date,
        SipInstallments.id != item.id,
    )
    if db.scalar(taken) is None:
        item.purchase_date = txn.txn_date


def delete(db: Session, user_id: int, transaction_id: int) -> None:
    txn = _get(db, user_id, transaction_id)
    lock_user(db, user_id)
    # Without this, the SIP would buy it again on its next run.
    db.execute(update(SipInstallments).where(SipInstallments.transaction_id == txn.id).values(status="SKIPPED"))
    db.delete(txn)
    holding_service.rebuild(db, user_id, txn.scheme_code)
    db.commit()


def _found(user_id: int, asked: Narrowing) -> Select:
    """The user's transactions that fit what every tab of the transactions page is narrowed down to."""
    is_buy = Transactions.txn_type == "BUY"
    return (
        select(Transactions, Mutual_Funds)
        .join(Mutual_Funds, Mutual_Funds.scheme_code == Transactions.scheme_code)
        .outerjoin(Accounts, Accounts.id == Transactions.account_id)
        .where(
            Transactions.user_id == user_id,
            *narrowing_service.conditions(
                asked,
                texts=[
                    Mutual_Funds.scheme_name,
                    Mutual_Funds.variant,
                    Mutual_Funds.fund_house,
                    Mutual_Funds.category,
                    Accounts.name,
                    case((is_buy & Transactions.sip_id.is_not(None), "SIP purchase"), (is_buy, "Bought"), else_="Sold"),
                ],
                amount=Transactions.amount,
                on=Transactions.txn_date,
                accounts=[Transactions.account_id],
            ),
        )
    )


def count(user_id: int, asked: Narrowing) -> Select:
    return select(func.count()).select_from(_found(user_id, asked).with_only_columns(Transactions.id).subquery())


def list_page(
    db: Session,
    user_id: int,
    paging: PageRequest,
    asked: Narrowing,
    scheme_code: int | None = None,
    sip_id: int | None = None,
    txn_type: str | None = None,
    by_sip: bool | None = None,
) -> TransactionPage:
    found = _found(user_id, asked)
    if scheme_code is not None:
        found = found.where(Transactions.scheme_code == scheme_code)
    if sip_id is not None:
        found = found.where(Transactions.sip_id == sip_id)
    if txn_type is not None:
        found = found.where(Transactions.txn_type == txn_type)
    if by_sip is not None:
        found = found.where(Transactions.sip_id.is_not(None) if by_sip else Transactions.sip_id.is_(None))
    total = db.scalar(select(func.count()).select_from(found.with_only_columns(Transactions.id).subquery()))
    rows = db.execute(
        found.order_by(Transactions.txn_date.desc(), Transactions.id.desc()).limit(paging.limit).offset(paging.offset)
    )
    return TransactionPage(total=total, items=[_out(txn, fund.full_name) for txn, fund in rows])


@kept_assets
def movements(db: Session, user_id: int) -> list[AccountMovement]:
    """Purchases out of the user's accounts, and sales into them."""
    rows = db.execute(
        select(Transactions, Mutual_Funds)
        .join(Mutual_Funds, Mutual_Funds.scheme_code == Transactions.scheme_code)
        .where(Transactions.user_id == user_id, Transactions.account_id.is_not(None))
    )
    result = []
    for txn, fund in rows:
        is_buy = txn.txn_type == "BUY"
        what = "SIP in" if txn.sip_id else "Bought" if is_buy else "Sold"
        result.append(
            AccountMovement(
                account_id=txn.account_id,
                on=txn.txn_date,
                amount=-txn.amount if is_buy else txn.amount,
                label=f"{what} {fund.full_name}",
                source=holding_service.ASSET_TYPE,
                ref=str(txn.scheme_code),
                order=txn.id,
                is_recurring=txn.sip_id is not None,
                trade=(Transactions.__tablename__, txn.id, "funds"),
            )
        )
    return result

"""The accounts themselves. What is in them is worked out by balance_service."""

from datetime import date

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.errors import Conflict, InvalidRequest, NotFound
from app.models import AccountEntries, Accounts
from app.schemas.accounts import AccountIn

CARD = "CREDIT_CARD"


def find(db: Session, user_id: int, account_id: int) -> Accounts:
    account = db.get(Accounts, account_id)
    if account is None or account.user_id != user_id:  # don't reveal that somebody else's exists
        raise NotFound("Account not found")
    return account


def find_open(db: Session, user_id: int, account_id: int) -> Accounts:
    account = find(db, user_id, account_id)
    if account.closed_on is not None:
        raise Conflict(f"{account.name} is closed")
    return account


def all_of(db: Session, user_id: int) -> list[Accounts]:
    return list(db.scalars(select(Accounts).where(Accounts.user_id == user_id).order_by(Accounts.id)))


def signed(account: Accounts, amount):
    """What is owed on a card is typed as a plain number and kept as less than zero, and the other way round."""
    return -amount if account.type == CARD else amount


def _refuse_same_name(db: Session, user_id: int, name: str, account_id: int | None = None) -> None:
    """Accounts are picked by name, on screen and by voice."""
    same = select(Accounts.id).where(Accounts.user_id == user_id, func.lower(Accounts.name) == name.lower())
    if db.scalar(same.where(Accounts.id != (account_id or 0))) is not None:
        raise Conflict(f"You already have an account called {name}")


def _fill(account: Accounts, details: AccountIn) -> None:
    for name, value in details.model_dump().items():
        setattr(account, name, value)
    account.opening_balance = signed(account, details.opening_balance)


def add(db: Session, user_id: int, details: AccountIn) -> int:
    _refuse_same_name(db, user_id, details.name)
    account = Accounts(user_id=user_id)
    _fill(account, details)
    db.add(account)
    db.commit()
    return account.id


def change(db: Session, user_id: int, account_id: int, details: AccountIn) -> None:
    account = find(db, user_id, account_id)
    if (account.type == CARD) != (details.type == CARD):
        raise InvalidRequest("A credit card can't become another kind of account. Add a new account instead.")
    _refuse_same_name(db, user_id, details.name, account_id)
    _fill(account, details)
    db.commit()


def close(db: Session, user_id: int, account_id: int, on: date) -> None:
    find_open(db, user_id, account_id).closed_on = on
    db.commit()


def reopen(db: Session, user_id: int, account_id: int) -> None:
    find(db, user_id, account_id).closed_on = None
    db.commit()


def delete(db: Session, user_id: int, account_id: int) -> None:
    """Only for an account added by mistake. One with history is closed instead."""
    account = find(db, user_id, account_id)
    used = select(AccountEntries.id).where(
        or_(AccountEntries.account_id == account_id, AccountEntries.to_account_id == account_id)
    )
    if db.scalar(used.limit(1)) is not None:
        raise Conflict(f"{account.name} has transactions, so close it instead. Its history stays.")
    db.delete(account)
    db.commit()

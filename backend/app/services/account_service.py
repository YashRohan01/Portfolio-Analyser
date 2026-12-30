"""The accounts themselves. What is in them is worked out by balance_service."""

from datetime import date
from decimal import Decimal

from sqlalchemy import delete as delete_rows
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.errors import Conflict, InvalidRequest, NotFound
from app.models import (
    SIPS,
    AccountEntries,
    Accounts,
    InvestmentEntries,
    Investments,
    Loans,
    RecurringPayments,
    StatementImports,
    StatementLines,
    StockTransactions,
    Transactions,
)
from app.schemas.accounts import AccountIn
from app.services.kept_reads import kept_assets
from app.utils.dates import today

CARD = "CREDIT_CARD"

# Everything that can belong to an account
LINKS = (
    AccountEntries.account_id,
    AccountEntries.to_account_id,
    SIPS.account_id,
    Transactions.account_id,
    StockTransactions.account_id,
    Investments.account_id,
    Investments.closed_account_id,
    Investments.moved_to_id,
    InvestmentEntries.account_id,
    Loans.account_id,
    RecurringPayments.account_id,
    StatementImports.account_id,
    StatementLines.other_account_id,
)


# Given out in this order, so two accounts side by side are easy to tell apart. The names are in lib/accounts.ts
COLORS = ("#3E63DD", "#F76B15", "#12A594", "#D6409F", "#F5D90A", "#8E4EC6", "#30A46C", "#E5484D", "#EDEDED")


def default_color(account: Accounts) -> str:
    """For an account whose colour nobody picked. It stays the same for this account."""
    return COLORS[(account.id - 1) % len(COLORS)]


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


def check_link(db: Session, user_id: int, account_id: int | None, before: int | None = None) -> None:
    """Refuse somebody else's account, and a closed one unless it was chosen before it closed."""
    if account_id is not None:
        (find if account_id == before else find_open)(db, user_id, account_id)


@kept_assets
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
    account.opening_balance = signed(account, details.opening_balance or Decimal(0))


def add(db: Session, user_id: int, details: AccountIn) -> int:
    _refuse_same_name(db, user_id, details.name)
    account = Accounts(user_id=user_id)
    _fill(account, details)
    db.add(account)
    db.commit()
    return account.id


def add_moved(db: Session, user_id: int, name: str, bank: str | None, balance: Decimal) -> int:
    """A savings account that was among the investments. The caller commits."""
    name = name[:60]
    _refuse_same_name(db, user_id, name)
    account = Accounts(
        user_id=user_id,
        type="SAVINGS",
        name=name,
        bank=bank and bank[:60],
        opening_balance=balance,
        opened_on=today(),
        upi_ids=[],
    )
    db.add(account)
    db.flush()
    return account.id


def change(db: Session, user_id: int, account_id: int, details: AccountIn) -> None:
    """The caller commits."""
    account = find(db, user_id, account_id)
    if (account.type == CARD) != (details.type == CARD):
        raise InvalidRequest("A credit card can't become another kind of account. Add a new account instead.")
    _refuse_same_name(db, user_id, details.name, account_id)
    _fill(account, details)
    if account.opened_on is None:
        _forget_starts(db, account)
    else:
        _forget_gaps(db, account)


def _forget_starts(db: Session, account: Accounts) -> None:
    """Without a starting day no statement moved it, and there are no months to make up for."""
    moved = (StatementImports.account_id == account.id, StatementImports.old_opened_on.is_not(None))
    gaps = db.scalars(select(StatementImports.correction_id).where(*moved)).all()
    db.execute(
        update(StatementImports)
        .where(*moved)
        .values(old_opened_on=None, old_opening_balance=None, correction_id=None)
        .execution_options(synchronize_session=False)
    )
    db.execute(
        delete_rows(AccountEntries)
        .where(AccountEntries.id.in_([item for item in gaps if item is not None]))
        .execution_options(synchronize_session=False)
    )


def _forget_gaps(db: Session, account: Accounts) -> None:
    """A later start already includes the months before it, so their correction goes back there and no longer counts."""
    db.execute(
        update(AccountEntries)
        .where(
            AccountEntries.id == StatementImports.correction_id,
            StatementImports.account_id == account.id,
            StatementImports.old_opened_on <= account.opened_on,
        )
        .values(entry_date=StatementImports.old_opened_on - 1)
        .execution_options(synchronize_session=False)
    )


def close(db: Session, user_id: int, account_id: int, on: date) -> None:
    find_open(db, user_id, account_id).closed_on = on
    db.commit()


def reopen(db: Session, user_id: int, account_id: int) -> None:
    find(db, user_id, account_id).closed_on = None
    db.commit()


def delete(db: Session, user_id: int, account_id: int) -> None:
    """Only for an account added by mistake. One with history is closed instead."""
    account = find(db, user_id, account_id)
    if any(db.scalar(select(column).where(column == account_id).limit(1)) for column in LINKS):
        raise Conflict(f"{account.name} is in use, so close it instead. Its history stays.")
    db.delete(account)
    db.commit()

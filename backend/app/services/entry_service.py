"""Expenses, income, transfers and corrections: adding, changing, finding and deleting them."""

from collections.abc import Iterable
from datetime import date, time
from decimal import Decimal

from sqlalchemy import Select, case, func, or_, select
from sqlalchemy.orm import Session, aliased

from app.calculations.payees import plain
from app.core.errors import InvalidRequest, NotFound, about
from app.models import AccountEntries, Accounts, Categories
from app.schemas.entries import EntryIn, EntryOut, EntryPage, PayeeOut
from app.schemas.narrowing import Narrowing
from app.services import account_service, category_service, narrowing_service, voice_request_service
from app.services.contracts import AccountMovement
from app.services.kept_reads import kept
from app.utils.dates import now

SOURCE = "ENTRY"
RECURRING = "RECURRING"
CORRECTED = "Balance correction"

ToAccounts = aliased(Accounts)
Mains = aliased(Categories)
ROWS = (
    select(AccountEntries, Accounts.name, ToAccounts.name, Categories.name, Mains.name)
    .join(Accounts, Accounts.id == AccountEntries.account_id)
    .outerjoin(ToAccounts, ToAccounts.id == AccountEntries.to_account_id)
    .outerjoin(Categories, Categories.id == AccountEntries.category_id)
    .outerjoin(Mains, Mains.id == Categories.parent_id)
)


def _out(
    entry: AccountEntries, account: str, to_account: str | None, category: str | None, main: str | None
) -> EntryOut:
    return EntryOut(
        id=entry.id,
        kind=entry.kind,
        account_id=entry.account_id,
        account_name=account,
        to_account_id=entry.to_account_id,
        to_account_name=to_account,
        entry_date=entry.entry_date,
        entry_time=entry.entry_time,
        amount=entry.amount,
        payee=entry.payee,
        category_id=entry.category_id,
        category_name=main or category,
        subcategory_name=category if main else None,
        note=entry.note,
        source=entry.source,
    )


def find(db: Session, user_id: int, entry_id: int) -> AccountEntries:
    entry = db.get(AccountEntries, entry_id)
    if entry is None or entry.user_id != user_id:
        raise NotFound("Transaction not found")
    return entry


def get_many(db: Session, user_id: int, ids: Iterable[int]) -> dict[int, EntryOut]:
    rows = db.execute(ROWS.where(AccountEntries.user_id == user_id, AccountEntries.id.in_(list(ids))))
    return {row[0].id: _out(*row) for row in rows}


def _account(db: Session, user_id: int, account_id: int, before: tuple[int | None, ...]) -> Accounts:
    """A closed account can't get new transactions, but its old ones can still be corrected."""
    look = account_service.find if account_id in before else account_service.find_open
    return look(db, user_id, account_id)


def _fill(db: Session, user_id: int, entry: AccountEntries, details: EntryIn, suggester=None) -> None:
    before = (entry.account_id, entry.to_account_id)
    _account(db, user_id, details.account_id, before)
    if details.to_account_id is not None:
        _account(db, user_id, details.to_account_id, before)
    category_id = details.category_id
    if category_id is not None:
        category_service.find(db, user_id, category_id)
    elif "category_id" not in details.model_fields_set and details.kind != "TRANSFER":
        suggester = suggester or category_service.suggester(db, user_id)
        category_id = suggester.suggest(details.kind, details.payee, details.note).category_id
    for name in ("kind", "account_id", "to_account_id", "entry_date", "amount"):
        setattr(entry, name, getattr(details, name))
    if "entry_time" in details.model_fields_set:
        entry.entry_time = details.entry_time
    entry.payee = details.payee or None
    entry.payee_key = plain(details.payee) or None
    entry.note = details.note or None
    entry.category_id = category_id


def _save(db: Session, user_id: int, entry: AccountEntries, details: EntryIn) -> EntryOut:
    _fill(db, user_id, entry, details)
    db.add(entry)
    db.flush()
    if details.remember != "ONCE":
        if entry.payee_key is None:
            raise InvalidRequest("Enter a payee with letters or numbers, so it can be remembered")
        category_service.remember(db, user_id, entry, details.remember)
    db.flush()
    result = get_many(db, user_id, [entry.id])[entry.id]
    db.commit()
    return result


def add(db: Session, user_id: int, details: EntryIn) -> EntryOut:
    spoken = details.voice_request_id is not None
    if spoken:
        voice_request_service.mark_saved(db, user_id, details.voice_request_id)
    return _save(db, user_id, AccountEntries(user_id=user_id, source="VOICE" if spoken else "TYPED"), details)


def add_several(db: Session, user_id: int, items: list[EntryIn]) -> None:
    """All or none. Accounts and categories are looked up once, however many use them."""
    spoken = {item.voice_request_id for item in items} - {None}
    for request_id in spoken:
        voice_request_service.mark_saved(db, user_id, request_id)
    suggester = category_service.suggester(db, user_id)
    ids = {number for item in items for number in (item.account_id, item.to_account_id)} - {None}
    _held = db.scalars(select(Accounts).where(Accounts.id.in_(ids))).all()  # so that each is found without a look-up
    rows = []
    for place, details in enumerate(items, 1):
        with about(f"Transaction {place}"):
            entry = AccountEntries(user_id=user_id, source="VOICE" if details.voice_request_id else "TYPED")
            _fill(db, user_id, entry, details, suggester)
            if details.remember != "ONCE" and entry.payee_key is None:
                raise InvalidRequest("Enter a payee with letters or numbers, so it can be remembered")
            rows.append(entry)
    db.add_all(rows)
    db.flush()
    for entry, details in zip(rows, items, strict=True):
        if details.remember != "ONCE":
            category_service.remember(db, user_id, entry, details.remember)
    db.commit()


def change(db: Session, user_id: int, entry_id: int, details: EntryIn) -> EntryOut:
    entry = find(db, user_id, entry_id)
    if entry.kind == "CORRECTION":
        raise InvalidRequest("A correction can't be edited. Delete it and correct the balance again.")
    return _save(db, user_id, entry, details)


def correct(db: Session, user_id: int, account_id: int, on: date, difference: Decimal) -> None:
    """A visible line that brings the balance in step with the bank."""
    entry = AccountEntries(user_id=user_id, account_id=account_id, kind="CORRECTION", entry_date=on, amount=difference)
    entry.entry_time = now().time()
    db.add(entry)
    db.commit()


def delete(db: Session, user_id: int, entry_id: int) -> None:
    db.delete(find(db, user_id, entry_id))
    db.commit()


# ---------- Reading ----------


def _found(user_id: int, asked: Narrowing) -> Select:
    """The user's transactions that fit what every tab of the transactions page is narrowed down to."""
    kind = AccountEntries.kind
    return ROWS.where(
        AccountEntries.user_id == user_id,
        *narrowing_service.conditions(
            asked,
            texts=[
                AccountEntries.payee,
                AccountEntries.note,
                Categories.name,
                Mains.name,
                Accounts.name,
                ToAccounts.name,
                case((kind == "CORRECTION", CORRECTED), else_=kind),
            ],
            amount=AccountEntries.amount,
            on=AccountEntries.entry_date,
            accounts=[AccountEntries.account_id, AccountEntries.to_account_id],
        ),
    )


def count(user_id: int, asked: Narrowing) -> Select:
    return select(func.count()).select_from(_found(user_id, asked).with_only_columns(AccountEntries.id).subquery())


def list_page(
    db: Session,
    user_id: int,
    asked: Narrowing,
    *,
    kind: str | None = None,
    category_ids: list[int] | None = None,
    uncategorised: bool = False,
    limit: int = 30,
    offset: int = 0,
) -> EntryPage:
    found = _found(user_id, asked)
    if kind is not None:
        found = found.where(AccountEntries.kind == kind)
    if category_ids:
        found = found.where(or_(Categories.id.in_(category_ids), Categories.parent_id.in_(category_ids)))
    if uncategorised:
        found = found.where(AccountEntries.category_id.is_(None), AccountEntries.kind.in_(["EXPENSE", "INCOME"]))
    total = db.scalar(select(func.count()).select_from(found.with_only_columns(AccountEntries.id).subquery()))
    rows = db.execute(
        found.order_by(
            AccountEntries.entry_date.desc(), AccountEntries.entry_time.desc().nulls_last(), AccountEntries.id.desc()
        )
        .limit(limit)
        .offset(offset)
    )
    items = [_out(*row) for row in rows]
    _offer_categories(db, user_id, items)
    return EntryPage(total=total, items=items)


def _offer_categories(db: Session, user_id: int, items: list[EntryOut]) -> None:
    """For payments without a category, the ones that would fit."""
    unsorted = [item for item in items if item.category_id is None and item.kind in ("EXPENSE", "INCOME")]
    if not unsorted:
        return
    suggester = category_service.suggester(db, user_id)
    for item in unsorted:
        found = suggester.suggest(item.kind, item.payee, item.note)
        item.category_options = found.options or [found.category_id] * (found.category_id is not None)
    db.commit()  # the first look-up creates the user's categories


def payees(db: Session, user_id: int, q: str, limit: int = 8) -> list[PayeeOut]:
    """Past payees that fit what is being typed, the most used first."""
    rows = db.execute(
        select(func.max(AccountEntries.payee), func.count())
        .where(
            AccountEntries.user_id == user_id,
            AccountEntries.payee_key.is_not(None),
            AccountEntries.payee.icontains(q.strip(), autoescape=True),
        )
        .group_by(AccountEntries.payee_key)
        .order_by(func.count().desc(), func.max(AccountEntries.id).desc())
        .limit(limit)
    )
    return [PayeeOut(payee=payee, count=count) for payee, count in rows]


def last_account(db: Session, user_id: int) -> int | None:
    """The account of the newest transaction."""
    return db.scalar(
        select(AccountEntries.account_id)
        .join(Accounts, Accounts.id == AccountEntries.account_id)
        .where(AccountEntries.user_id == user_id, AccountEntries.kind != "CORRECTION", Accounts.closed_on.is_(None))
        .order_by(AccountEntries.id.desc())
        .limit(1)
    )


@kept
def movements(db: Session, user_id: int) -> list[AccountMovement]:
    """Every entry as money into or out of an account. A transfer is one of each."""
    result = []
    for entry, account, to_account, category, _ in db.execute(ROWS.where(AccountEntries.user_id == user_id)):
        # What fills a gap between statements comes before the first transaction after it
        order = 0 if entry.kind == "CORRECTION" and entry.source == "STATEMENT" else entry.id

        def move(
            account_id: int, amount: Decimal, label: str, entry: AccountEntries = entry, order: int = order
        ) -> None:
            result.append(
                AccountMovement(
                    account_id,
                    entry.entry_date,
                    amount,
                    label,
                    SOURCE,
                    entry.public_id,
                    order,
                    entry.id,
                    entry.entry_time or time.min,
                    is_recurring=entry.source == RECURRING,
                )
            )

        if entry.kind == "TRANSFER":
            move(entry.account_id, -entry.amount, f"Transfer to {to_account}")
            move(entry.to_account_id, entry.amount, f"Transfer from {account}")
        elif entry.kind == "CORRECTION":
            move(entry.account_id, entry.amount, CORRECTED)
        else:
            label = entry.payee or entry.note or category or entry.kind.capitalize()
            move(entry.account_id, entry.amount if entry.kind == "INCOME" else -entry.amount, label)
    return result

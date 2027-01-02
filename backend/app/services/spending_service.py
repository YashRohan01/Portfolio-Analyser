"""Where the money went in a period, next to the period before it. Transfers and investments are not spending,
nor is paying back a credit card."""

from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal

from dateutil.relativedelta import relativedelta
from sqlalchemy import and_, exists, func, or_, select
from sqlalchemy.orm import Session, aliased

from app.core.errors import InvalidRequest
from app.models import AccountEntries, Accounts, Categories
from app.schemas.entries import SpendingOut, SpendingPart, SpendingPoint
from app.schemas.ids import RowId
from app.services import category_service
from app.services.account_service import CARD
from app.services.merchant_list import CARD_PAYMENT
from app.utils.dates import today

Mains = aliased(Categories)
ZERO = Decimal(0)
DAY = timedelta(days=1)


def _before(since: date, until: date) -> tuple[date, date]:
    """A period that starts on the first of a month is compared with the same days of the months before."""
    if since.day == 1:
        months = (until.year - since.year) * 12 + until.month - since.month + 1
        is_whole = (until + DAY).day == 1
        end = since - DAY if is_whole else min(until - relativedelta(months=months), since - DAY)
        return since - relativedelta(months=months), end
    length = until - since + DAY
    return since - length, since - DAY


def _step(since: date, until: date) -> str:
    days = (until - since).days
    return "DAY" if days <= 45 else "WEEK" if days <= 200 else "MONTH"


def _bar(day: date, step: str, since: date) -> date:
    """The first day of the bar a day belongs to."""
    if step == "WEEK":
        day -= timedelta(days=day.weekday())
    elif step == "MONTH":
        day = day.replace(day=1)
    return max(day, since)


def _points(spent: dict[date, Decimal], since: date, until: date, step: str) -> list[SpendingPoint]:
    bars: dict[date, Decimal] = {}
    day = since
    while day <= until:
        bar = _bar(day, step, since)
        bars[bar] = bars.get(bar, ZERO) + spent.get(day, ZERO)
        day += DAY
    return [SpendingPoint(date=bar, amount=float(amount)) for bar, amount in bars.items()]


def _parts(now: dict, then: dict, names: dict, total: Decimal, table: str | None = None) -> list[SpendingPart]:
    parts = [
        SpendingPart(
            ref=RowId.of(table, key) if table and key is not None else None,
            name=names[key],
            amount=now.get(key, ZERO),
            share=float(now.get(key, ZERO) / total) if total else 0,
            previous=then.get(key, ZERO),
        )
        for key in {**now, **then}
    ]
    return sorted(parts, key=lambda part: (-part.amount, -part.previous, part.name))


def _tree(
    now: dict[tuple, Decimal], then: dict[tuple, Decimal], names: list[tuple[dict, str]], total: Decimal
) -> list[SpendingPart]:
    """Parts within parts. A key such as (account, category, subcategory) has one step for each level.
    `names` holds the names of a level and the table they are from."""
    (level, table), *deeper = names
    first_now, first_then = (_by_first(side) for side in (now, then))
    parts = _parts(
        {key: sum(side.values(), ZERO) for key, side in first_now.items()},
        {key: sum(side.values(), ZERO) for key, side in first_then.items()},
        level,
        total,
        table,
    )
    if deeper:
        for part in parts:
            inside, before = first_now.get(part.ref, {}), first_then.get(part.ref, {})
            if any(rest[0] is not None for rest in {**inside, **before}):  # something more is known
                part.parts = _tree(inside, before, deeper, part.amount)
    return parts


def _by_first(side: dict[tuple, Decimal]) -> dict:
    result: dict = defaultdict(dict)
    for (first, *rest), amount in side.items():
        result[first][tuple(rest)] = amount
    return result


def _largest(parts: list[SpendingPart], top: int = 10) -> list[SpendingPart]:
    """The largest parts, and the rest as one."""
    if len(parts) <= top + 1:
        return parts
    rest = parts[top:]
    other = SpendingPart(
        ref=None,
        name=f"{len(rest)} others",
        amount=sum((part.amount for part in rest), ZERO),
        share=sum(part.share for part in rest),
        previous=sum((part.previous for part in rest), ZERO),
    )
    return [*parts[:top], other]


def _counts(user_id: int):
    """Leaves out what pays back a card that is in the app. What was bought with it is counted already."""
    paid = aliased(Categories)
    main = select(paid.id).where(paid.user_id == user_id, paid.key == CARD_PAYMENT).scalar_subquery()
    below = select(paid.id).where(paid.parent_id == main)
    has_card = exists().where(Accounts.user_id == user_id, Accounts.type == CARD).correlate(None)
    return or_(
        AccountEntries.category_id.is_(None),
        and_(func.coalesce(AccountEntries.category_id != main, True), AccountEntries.category_id.not_in(below)),
        and_(AccountEntries.kind == "EXPENSE", ~has_card),
    )


def report(
    db: Session,
    user_id: int,
    since: date | None = None,
    until: date | None = None,
    account_ids: list[int] | None = None,
) -> SpendingOut:
    until = min(until or today(), today())
    since = since or until.replace(day=1)
    if since > until:
        raise InvalidRequest("The first day of the period is after the last one")
    if (until - since).days > 366 * 30:
        raise InvalidRequest("Pick a shorter period")
    category_service.prepare(db, user_id)
    before = _before(since, until)
    query = (
        select(AccountEntries, Accounts.name, Categories, Mains)
        .join(Accounts, Accounts.id == AccountEntries.account_id)
        .outerjoin(Categories, Categories.id == AccountEntries.category_id)
        .outerjoin(Mains, Mains.id == Categories.parent_id)
        .where(
            AccountEntries.user_id == user_id,
            AccountEntries.kind == "EXPENSE",
            AccountEntries.entry_date.between(before[0], until),
            _counts(user_id),
        )
    )
    if account_ids:
        query = query.where(AccountEntries.account_id.in_(account_ids))

    now: dict[str, dict] = defaultdict(lambda: defaultdict(Decimal))
    then: dict[str, dict] = defaultdict(lambda: defaultdict(Decimal))
    payees = {"": "No payee"}
    categories: dict[int | None, str] = {None: "Without a category"}
    parts: dict[int | None, str] = {None: "No subcategory"}
    accounts: dict[int, str] = {}
    count = 0
    for entry, account, category, main in db.execute(query):
        if entry.entry_date >= since:
            side, count = now, count + 1
        elif entry.entry_date <= before[1]:
            side = then
        else:
            continue
        payee = entry.payee_key or ""
        payees[payee] = entry.payee or payees[""]
        main_id = part_id = None
        if category is not None:
            main_id, part_id = (main.id, category.id) if main else (category.id, None)
            categories[main_id] = (main or category).name
            parts[part_id] = category.name if main else parts[None]
        accounts[entry.account_id] = account
        for group, key in (
            ("day", entry.entry_date),
            ("category", (main_id, part_id)),
            ("payee", payee),
            ("account", (entry.account_id, main_id, part_id)),
        ):
            side[group][key] += entry.amount
    total, previous = sum(now["day"].values(), ZERO), sum(then["day"].values(), ZERO)
    step = _step(since, until)
    by_category, by_part = (categories, Categories.__tablename__), (parts, Categories.__tablename__)
    return SpendingOut(
        since=since,
        until=until,
        previous_since=before[0],
        previous_until=before[1],
        total=total,
        previous=previous,
        count=count,
        step=step,
        points=_points(now["day"], since, until, step),
        by_category=_tree(now["category"], then["category"], [by_category, by_part], total),
        by_payee=_largest(_parts(now["payee"], then["payee"], payees, total)),
        by_account=_tree(
            now["account"], then["account"], [(accounts, Accounts.__tablename__), by_category, by_part], total
        ),
    )


def total(db: Session, user_id: int, kind: str, since: date, until: date) -> Decimal:
    """All expenses or all income of a period."""
    query = select(func.sum(AccountEntries.amount)).where(
        AccountEntries.user_id == user_id,
        AccountEntries.kind == kind,
        AccountEntries.entry_date.between(since, until),
        _counts(user_id),
    )
    return db.scalar(query) or ZERO

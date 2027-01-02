"""Recurring payments: money that leaves an account again and again, with or without going into something.

Each payment becomes an ordinary expense, or a deposit into the investment it is linked to, so there is one record of
it and it is taken from the account once. SIPs and recurring deposits take their money themselves. They are listed
here next to the others, and never get a payment of their own.
"""

import logging
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import Subquery, func, select
from sqlalchemy import delete as delete_rows
from sqlalchemy.orm import Session

from app.calculations.payees import plain
from app.calculations.schedule import describe, occurrence, occurrences
from app.core.errors import Conflict, InvalidRequest, NotFound, about
from app.models import AccountEntries, Accounts, InvestmentEntries, Investments, Loans, RecurringPayments
from app.schemas.pages import PageRequest, cut
from app.schemas.recurring import (
    LinkOut,
    PlanOut,
    PreviewOut,
    RecurringChange,
    RecurringIn,
    RecurringNew,
    RecurringOut,
    RecurringPage,
    RecurringPreview,
)
from app.schemas.schedule import LATEST, LaterOut, Schedule
from app.services import (
    account_service,
    activity_recorder,
    category_service,
    entry_service,
    fund_portfolio_service,
    investment_service,
    loan_service,
    sip_service,
)
from app.services.contracts import DuePayment
from app.services.kept_reads import kept_assets
from app.services.transaction_service import lock_user
from app.utils.dates import today

log = logging.getLogger(__name__)

MAX_PAST = 1000
MONTH = timedelta(days=30)
MONTHLY = "Every month"
ZERO = Decimal(0)


# ---------- Dates ----------


def _day(plan: RecurringPayments, index: int) -> date:
    return occurrence(plan.start_date, plan.interval_count, plan.interval_unit, index, plan.repeat_on)


def next_date(plan: RecurringPayments) -> date | None:
    """The payment that is due next, unless the plan has ended. A paused plan keeps its place."""
    day = _day(plan, plan.next_index)
    return None if plan.end_date is not None and day > plan.end_date else day


def _status(plan: RecurringPayments) -> str:
    if next_date(plan) is None:
        return "FINISHED"
    return "PAUSED" if plan.is_paused else "ACTIVE"


def _end_of(schedule: Schedule) -> date | None:
    if not schedule.installment_count:
        return schedule.end_date
    try:
        last = occurrence(
            schedule.start_date,
            schedule.interval_count,
            schedule.interval_unit,
            schedule.installment_count - 1,
            schedule.repeat_on,
        )
    except (OverflowError, ValueError):
        last = date.max
    if last > LATEST:
        raise InvalidRequest("That many payments would run past the year 2100")
    return last


def _past(schedule: Schedule) -> list[date]:
    """The payments before today."""
    until = min(today() - timedelta(days=1), _end_of(schedule) or date.max)
    shortest = schedule.interval_count * {"DAY": 1, "WEEK": 7, "MONTH": 28, "YEAR": 365}[schedule.interval_unit]
    if (until - schedule.start_date).days / shortest > MAX_PAST:
        raise InvalidRequest(f"That makes more than {MAX_PAST} past payments. Pick a later first payment.")
    found = occurrences(
        schedule.start_date, schedule.interval_count, schedule.interval_unit, until, repeat_on=schedule.repeat_on
    )
    return [day for _, day in found]


def preview(details: RecurringPreview) -> PreviewOut:
    past, end = _past(details), _end_of(details)
    following = occurrence(
        details.start_date, details.interval_count, details.interval_unit, len(past), details.repeat_on
    )
    return PreviewOut(
        frequency=describe(details.interval_count, details.interval_unit, details.start_date, details.repeat_on),
        past_count=len(past),
        past_amount=details.amount * len(past),
        next_date=None if end and following > end else following,
    )


# ---------- Adding and changing ----------


def _find(db: Session, user_id: int, plan_id: int) -> RecurringPayments:
    plan = db.get(RecurringPayments, plan_id, populate_existing=True)
    if plan is None or plan.user_id != user_id:
        raise NotFound("Recurring payment not found")
    return plan


def _check_links(db: Session, user_id: int, plan: RecurringPayments, details: RecurringIn) -> None:
    """Each link has to be the user's own, and nothing may take the same money a second time."""
    if details.investment_id is not None and details.investment_id != plan.investment_id:
        investment_service.check_takes_recurring(db, user_id, details.investment_id)
    if details.loan_id is not None and details.loan_id != plan.loan_id:
        loan = loan_service.find(db, user_id, details.loan_id)
        others = select(RecurringPayments).where(RecurringPayments.loan_id == loan.id)
        if any(item.id != plan.id and next_date(item) for item in db.scalars(others)):
            raise Conflict(f"The EMI of {loan.name} is already paid by another recurring payment")


def check(db: Session, user_id: int) -> None:
    """After an undo: what came back may pay for the same thing as what was added since."""
    seen = set()
    for plan in _all(db, user_id):
        if next_date(plan) is None:
            continue
        if plan.investment_id is not None:
            investment_service.check_not_paid_twice(db, user_id, plan.investment_id)
        if plan.loan_id in seen:
            raise Conflict("Two recurring payments would pay the EMI of the same loan. Delete one of them first.")
        if plan.loan_id is not None:
            seen.add(plan.loan_id)


def _fill(db: Session, user_id: int, plan: RecurringPayments, details: RecurringIn) -> None:
    account_service.check_link(db, user_id, details.account_id, plan.account_id)
    _check_links(db, user_id, plan, details)
    for name in ("name", "amount", "account_id", "investment_id", "loan_id"):
        setattr(plan, name, getattr(details, name))
    plan.note = details.note or None
    if details.investment_id is not None:
        plan.category_id = None  # an investment is not spending
    elif details.category_id is not None:
        category_service.find(db, user_id, details.category_id)
        plan.category_id = details.category_id
    elif "category_id" in details.model_fields_set:
        plan.category_id = None
    else:
        plan.category_id = (
            category_service.suggester(db, user_id).suggest("EXPENSE", details.name, details.note).category_id
        )


def _schedule(plan: RecurringPayments, details: RecurringIn) -> None:
    for name in ("interval_count", "interval_unit", "repeat_on", "start_date"):
        setattr(plan, name, getattr(details, name))
    plan.next_index = 0


def add(db: Session, user_id: int, details: RecurringNew) -> None:
    lock_user(db, user_id)
    plan = RecurringPayments(user_id=user_id)
    _fill(db, user_id, plan, details)
    _schedule(plan, details)
    plan.end_date = _end_of(details)
    past = _past(details)
    if not details.add_past:
        plan.next_index = len(past)
        if next_date(plan) is None:
            raise InvalidRequest("Its last payment is in the past, so nothing would be paid. Pick a later end.")
    db.add(plan)
    db.flush()
    _pay_due(db, plan)
    db.commit()


def change(db: Session, user_id: int, plan_id: int, details: RecurringChange) -> None:
    """Counts from the next payment on. What was paid stays, unless it is to go because the plan ended before it."""
    lock_user(db, user_id)
    _apply(db, _find(db, user_id, plan_id), details)
    db.commit()


def _apply(db: Session, plan: RecurringPayments, details: RecurringChange) -> None:
    user_id = plan.user_id
    before = (plan.interval_count, plan.interval_unit, plan.repeat_on, next_date(plan))
    after = (details.interval_count, details.interval_unit, details.repeat_on, details.start_date)
    _fill(db, user_id, plan, details)
    plan.end_date = _end_of(details)
    if plan.end_date is not None and plan.end_date < details.start_date:
        _end_early(db, plan, plan.end_date, is_same=before[:3] == after[:3] and before[3] in (None, after[3]))
        if details.remove_later:
            _remove_after(db, plan, plan.end_date)
        return
    # The same schedule keeps its first date, so one on the 31st isn't moved to the 29th by an edit in February
    if before != after:
        if details.start_date < today():
            raise InvalidRequest("Pick a next payment from today on")
        last = db.scalar(select(func.max(_paid_on(plan).c.day)))
        if last is not None and details.start_date <= last:
            raise InvalidRequest(f"It was already paid on {last:%d %b %Y}. Pick a later day for the next payment.")
        _schedule(plan, details)
    _pay_due(db, plan)


def change_some(db: Session, user_id: int, plan_id: int, changed: dict) -> None:
    """Changes only these fields, as they are called in RecurringChange. The caller commits."""
    plan = _find(db, user_id, plan_id)
    with about(plan.name):
        if (day := next_date(plan)) is None:
            raise Conflict("It has no payments left")
        same = ("name", "amount", "account_id", "category_id", "note", "investment_id", "loan_id", "end_date")
        rhythm = ("interval_count", "interval_unit", "repeat_on")
        now = {name: getattr(plan, name) for name in (*same, *rhythm)} | {"start_date": day}
        _apply(db, plan, RecurringChange(**(now | changed)))


def _end_early(db: Session, plan: RecurringPayments, end: date, is_same: bool) -> None:
    """No payment is left. The schedule stays, because there is nothing to plan any more."""
    if not is_same:
        raise InvalidRequest("The end date is before the next payment. Pick a later one, or leave it empty.")
    paid = db.scalar(select(func.min(_paid_on(plan).c.day)))
    first = min(plan.start_date, paid or plan.start_date)
    if end < first:
        raise InvalidRequest(f"Its first payment is on {first:%d %b %Y}. Pick an end date from then on, or delete it.")


def _remove_after(db: Session, plan: RecurringPayments, end: date) -> None:
    for table in (AccountEntries, InvestmentEntries):
        db.execute(delete_rows(table).where(table.recurring_id == plan.id, table.entry_date > end))
    if plan.investment_id is not None:
        investment_service.check(db, plan.user_id, plan.investment_id)


def later(db: Session, user_id: int, plan_id: int, day: date) -> LaterOut:
    """The payments that are recorded after a day."""
    plan = _find(db, user_id, plan_id)
    count, amount = 0, ZERO
    for table in (AccountEntries, InvestmentEntries):
        total = select(func.count(), func.coalesce(func.sum(table.amount), 0))
        rows, money = db.execute(total.where(table.recurring_id == plan.id, table.entry_date > day)).one()
        count, amount = count + rows, amount + money
    return LaterOut(count=count, amount=amount)


def _paid_on(plan: RecurringPayments) -> Subquery:
    """The days of the payments that are recorded."""
    return (
        select(AccountEntries.entry_date.label("day"))
        .where(AccountEntries.recurring_id == plan.id)
        .union_all(select(InvestmentEntries.entry_date).where(InvestmentEntries.recurring_id == plan.id))
        .subquery()
    )


def set_paused(db: Session, user_id: int, plan_id: int, paused: bool) -> None:
    """Nothing is paid while it is paused, and what was missed isn't made up for."""
    lock_user(db, user_id)
    pause(db, user_id, plan_id, paused)
    db.commit()


def pause(db: Session, user_id: int, plan_id: int, paused: bool) -> None:
    """The caller has locked the user, and commits."""
    plan = _find(db, user_id, plan_id)
    if paused:
        _pay_due(db, plan)  # up to today, in case the daily job hasn't run yet
    elif plan.is_paused:
        account_service.find_open(db, user_id, plan.account_id)
        if plan.investment_id is not None:
            investment_service.check_takes_recurring(db, user_id, plan.investment_id)
        while (day := next_date(plan)) and day < today():
            plan.next_index += 1
    plan.is_paused = paused
    _pay_due(db, plan)


def skip_next(db: Session, user_id: int, plan_id: int) -> None:
    lock_user(db, user_id)
    skip(db, user_id, plan_id)
    db.commit()


def skip(db: Session, user_id: int, plan_id: int, on: date | None = None) -> None:
    """Leaves out the next payment. With a day, only if it is still the one on that day. The caller commits."""
    plan = _find(db, user_id, plan_id)
    day = next_date(plan)
    if day is None:
        raise Conflict("It has no payments left")
    if on is not None and day != on:
        raise Conflict(f"{plan.name}: its next payment is no longer on {on:%d %b %Y}. Look at it again first.")
    plan.next_index += 1


def delete(db: Session, user_id: int, plan_id: int) -> None:
    """Ends it. What it paid stays in the accounts and investments."""
    lock_user(db, user_id)
    remove(db, user_id, plan_id)
    db.commit()


def remove(db: Session, user_id: int, plan_id: int) -> None:
    """The caller commits."""
    db.delete(_find(db, user_id, plan_id))


# ---------- Paying ----------


def _can_pay(db: Session, plan: RecurringPayments) -> bool:
    if db.get(Accounts, plan.account_id).closed_on is not None:
        return False
    return plan.investment_id is None or db.get(Investments, plan.investment_id).closed_on is None


def _pay_due(db: Session, plan: RecurringPayments) -> int:
    """Record every payment that has come up. Safe to repeat. The caller has locked the user, and commits."""
    due = []
    if not plan.is_paused:
        first = plan.next_index
        while (day := next_date(plan)) and day <= today():
            due.append(day)
            plan.next_index += 1
        if due and not _can_pay(db, plan):  # its account or investment was closed
            plan.next_index, plan.is_paused, due = first, True, []
    _pay(db, plan, due)
    db.flush()
    return len(due)


def _pay(db: Session, plan: RecurringPayments, days: list[date]) -> None:
    """All of them at once, because the database can be far away."""
    if plan.investment_id is not None and days:
        investment_service.deposit(
            db, plan.user_id, plan.investment_id, days, plan.amount, plan.account_id, recurring_id=plan.id
        )
        return
    db.add_all(
        AccountEntries(
            user_id=plan.user_id,
            account_id=plan.account_id,
            kind="EXPENSE",
            entry_date=day,
            amount=plan.amount,
            payee=plan.name,
            payee_key=plain(plan.name) or None,
            category_id=plan.category_id,
            note=plan.note,
            source=entry_service.RECURRING,
            recurring_id=plan.id,
        )
        for day in days
    )


def run_all(db: Session) -> int:
    """The daily job: record what is due for everybody."""
    paid = 0
    for plan_id, user_id in db.execute(
        select(RecurringPayments.id, RecurringPayments.user_id).where(RecurringPayments.is_paused.is_(False))
    ).all():
        try:
            lock_user(db, user_id)  # a second run waits here, and then finds nothing left to pay
            with activity_recorder.by_app(db, user_id, "recurring.run_all"):
                plan = db.get(RecurringPayments, plan_id, populate_existing=True)
                if plan is not None:
                    paid += _pay_due(db, plan)
                db.commit()
        except Exception:  # one broken plan must not stop everybody else's
            db.rollback()
            log.exception("Could not pay recurring payment %s", plan_id)
    return paid


# ---------- Reading ----------


@kept_assets
def _all(db: Session, user_id: int) -> list[RecurringPayments]:
    return list(
        db.scalars(select(RecurringPayments).where(RecurringPayments.user_id == user_id).order_by(RecurringPayments.id))
    )


def due_until(db: Session, user_id: int, until: date, since: date | None = None) -> list[DuePayment]:
    """What running plans will still take from the accounts, from today (or `since`) on."""
    result = []
    for plan in _all(db, user_id):
        if plan.is_paused:
            continue
        last = min(until, plan.end_date or until)
        for _, day in occurrences(
            plan.start_date, plan.interval_count, plan.interval_unit, last, plan.next_index, plan.repeat_on
        ):
            if day >= (since or today()):
                result.append(
                    DuePayment(
                        plan.public_id, plan.name, day, plan.amount, plan.account_id, category_id=plan.category_id
                    )
                )
    return result


def open_ones(db: Session, user_id: int) -> list[RecurringPayments]:
    """Those that still have payments to make, also when they are paused."""
    return [plan for plan in _all(db, user_id) if next_date(plan) is not None]


def running(db: Session, user_id: int) -> list[RecurringPayments]:
    return [plan for plan in _all(db, user_id) if _status(plan) == "ACTIVE"]


def paid_loans(db: Session, user_id: int) -> set[int]:
    """Loans whose EMI a running plan pays, so it isn't listed a second time."""
    return {plan.loan_id for plan in _all(db, user_id) if plan.loan_id is not None and _status(plan) == "ACTIVE"}


def _paid_counts(db: Session, user_id: int) -> dict[int, int]:
    result: dict[int, int] = {}
    for table in (AccountEntries, InvestmentEntries):
        rows = db.execute(
            select(table.recurring_id, func.count())
            .join(RecurringPayments, RecurringPayments.id == table.recurring_id)
            .where(RecurringPayments.user_id == user_id)
            .group_by(table.recurring_id)
        )
        for plan_id, count in rows:
            result[plan_id] = result.get(plan_id, 0) + count
    return result


def _payments(db: Session, user_id: int) -> list[RecurringOut]:
    investments = dict(db.execute(select(Investments.id, Investments.name).where(Investments.user_id == user_id)).all())
    loans = dict(db.execute(select(Loans.id, Loans.name).where(Loans.user_id == user_id)).all())
    counts = _paid_counts(db, user_id)
    result = []
    for plan in _all(db, user_id):
        into = investments.get(plan.investment_id) or loans.get(plan.loan_id)
        result.append(
            RecurringOut(
                kind="PAYMENT",
                ref=plan.public_id,
                name=plan.name,
                into=into if into != plan.name else None,
                amount=plan.amount,
                is_estimate=False,
                is_deducted=True,
                frequency=describe(plan.interval_count, plan.interval_unit, plan.start_date, plan.repeat_on),
                next_date=next_date(plan),
                status=_status(plan),
                account_id=plan.account_id,
                account_name=None,
                plan=PlanOut(
                    id=plan.id,
                    category_id=plan.category_id,
                    note=plan.note,
                    investment_id=plan.investment_id,
                    loan_id=plan.loan_id,
                    interval_count=plan.interval_count,
                    interval_unit=plan.interval_unit,
                    repeat_on=plan.repeat_on,
                    end_date=plan.end_date,
                    paid_count=counts.get(plan.id, 0),
                ),
            )
        )
    return result


def _from_elsewhere(db: Session, user_id: int) -> list[RecurringOut]:
    """SIPs, deposits that repeat, and EMIs that no recurring payment covers."""

    def item(kind: str, ref: str, name: str, account_id: int | None, **more) -> RecurringOut:
        usual = {"is_estimate": False, "is_deducted": account_id is not None, "frequency": MONTHLY, "status": "ACTIVE"}
        return RecurringOut(
            kind=kind,
            ref=ref,
            name=name,
            into=None,
            account_id=account_id,
            account_name=None,
            plan=None,
            **(usual | more),
        )

    listed = [sip for sip in sip_service.list_all(db, user_id) if sip.status in ("ACTIVE", "PAUSED")]
    isins = fund_portfolio_service.isins_of(db, [sip.name for sip in listed if sip.kind == "STOCK"])
    sips = [
        item(
            "SIP",
            sip.id,
            sip.name,
            sip.account_id,
            amount=sip.amount,
            is_estimate=sip.quantity is not None,
            frequency=sip.frequency,
            next_date=sip.next_date,
            status=sip.status,
            isin=isins.get(sip.name) if sip.kind == "STOCK" else None,
        )
        for sip in listed
    ]
    deposits = [
        item(
            "INSTALMENT",
            due.ref,
            due.name,
            due.account_id,
            amount=due.amount,
            next_date=due.on,
            issuer=due.issuer,
        )
        for due in investment_service.instalments_until(db, user_id, LATEST)
    ]
    covered = paid_loans(db, user_id)
    emis = [
        item(
            "EMI",
            loan.details.public_id,
            loan.details.name,
            loan.details.account_id,
            amount=loan.details.emi,
            next_date=loan.next_due,
            is_deducted=False,
            issuer=loan.details.lender,
        )
        for loan in loan_service.all_of(db, user_id)
        if loan.next_due and loan.details.id not in covered
    ]
    return sips + deposits + emis


ORDER = {"ACTIVE": 0, "PAUSED": 1, "FINISHED": 2}


def list_page(db: Session, user_id: int, paging: PageRequest) -> RecurringPage:
    """Running ones first, the soonest at the top."""
    found = _payments(db, user_id) + _from_elsewhere(db, user_id)
    found.sort(key=lambda item: (ORDER[item.status], item.next_date or date.max, item.name.lower()))
    names = {account.id: account.name for account in account_service.all_of(db, user_id)}
    page = cut(found, paging)
    for item in page.items:
        item.account_name = names.get(item.account_id)
    until = today() + MONTH
    month = [
        *due_until(db, user_id, until),
        *sip_service.due_until(db, user_id, until),
        *investment_service.instalments_until(db, user_id, until),
        *(item for item in found if item.kind == "EMI" and item.next_date <= until),
    ]
    return RecurringPage(total=page.total, items=page.items, month=sum((item.amount for item in month), ZERO))


def links(db: Session, user_id: int) -> list[LinkOut]:
    """What a recurring payment can go into, and what already takes its own payments."""
    covered = paid_loans(db, user_id)
    return [
        *(
            LinkOut(
                kind="SIP",
                ref=sip.id,
                name=sip.name,
                detail="SIP",
                amount=sip.amount,
                frequency=sip.frequency,
                next_date=sip.next_date,
                account_id=sip.account_id,
            )
            for sip in sip_service.list_all(db, user_id)
            if sip.status in ("ACTIVE", "PAUSED")
        ),
        *investment_service.recurring_links(db, user_id),
        *(
            LinkOut(
                kind="LOAN",
                ref=loan.details.public_id,
                name=loan.details.name,
                detail="Loan EMI",
                amount=loan.details.emi,
                next_date=loan.next_due,
                account_id=loan.details.account_id,
            )
            for loan in loan_service.all_of(db, user_id)
            if loan.owed and loan.details.id not in covered
        ),
    ]

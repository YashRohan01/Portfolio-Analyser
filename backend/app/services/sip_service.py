"""SIPs: planning the dates, posting them as transactions, and changing them later."""

import logging
from collections import defaultdict
from collections.abc import Sequence
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from app.calculations.price_series import PriceSeries
from app.calculations.schedule import describe, occurrence, occurrences
from app.core.errors import Conflict, InvalidRequest, NotFound, SourceUnavailable
from app.models import SIPS, Accounts, Mutual_Funds, SipInstallments, Transactions
from app.schemas.pages import PageRequest, cut
from app.schemas.sips import (
    LATEST,
    AddedDate,
    InstallmentChange,
    InstallmentOut,
    InstallmentPage,
    InstallmentsChange,
    InstallmentValues,
    PlannedDate,
    SipChange,
    SipCreate,
    SipOut,
    SipPage,
    SipPlan,
    SipPreview,
)
from app.services import account_service, fund_service, holding_service, nav_service
from app.services.contracts import DuePayment, Position
from app.services.transaction_service import UNIT, lock_user
from app.utils.dates import today

log = logging.getLogger(__name__)

# A SIP without an end keeps this much of its schedule filled in.
HORIZON = timedelta(days=365)
MAX_DATES = 3000


# ---------- Planning ----------


def _last_date(plan: SipPlan) -> date:
    if plan.installment_count:
        try:
            last = occurrence(
                plan.start_date,
                plan.interval_count,
                plan.interval_unit,
                plan.installment_count - 1,
                plan.repeat_on,
            )
        except (OverflowError, ValueError):
            last = date.max
        if last > LATEST:
            raise InvalidRequest("That many purchases would run past the year 2100")
        return last
    return plan.end_date or max(today(), plan.start_date) + HORIZON


def _is_skipped_by_default(day: date, unit: str) -> bool:
    """A daily SIP doesn't buy on weekends. Otherwise Monday would get three purchases."""
    return unit == "DAY" and day.weekday() >= 5


def preview(db: Session, plan: SipPlan, paging: PageRequest) -> SipPreview:
    """The purchase dates, for the user to pick from and change."""
    dates, prices, warning = _plan_dates(db, plan)
    page = cut(dates, paging)
    chosen = [item for item in dates if item.selected]
    return SipPreview(
        total=page.total,
        items=page.items,
        frequency=describe(plan.interval_count, plan.interval_unit, plan.start_date, plan.repeat_on),
        selected=len(chosen),
        selected_past=sum(item.is_past for item in chosen),
        last_date=dates[-1].date,
        before=dates[paging.offset - 1].date if 0 < paging.offset <= len(dates) else None,
        after=dates[end].date if (end := paging.offset + paging.limit) < len(dates) else None,
        first_nav_date=prices.first_date,
        warning=warning,
    )


def _plan_dates(db: Session, plan: SipPlan) -> tuple[list[PlannedDate], PriceSeries, str | None]:
    """The whole schedule, the fund's NAVs and what the user should know about them."""
    fund_service.get(db, plan.scheme_code)
    last = _last_date(plan)
    shortest = plan.interval_count * {"DAY": 1, "WEEK": 7, "MONTH": 28, "YEAR": 365}[plan.interval_unit]
    if (last - plan.start_date).days / shortest > MAX_DATES * 1.1:
        raise InvalidRequest(f"That makes more than {MAX_DATES} purchases. Pick a shorter period or a longer gap.")
    planned = occurrences(plan.start_date, plan.interval_count, plan.interval_unit, last, repeat_on=plan.repeat_on)
    if len(planned) > MAX_DATES:
        raise InvalidRequest(f"That makes more than {MAX_DATES} purchases. Pick a shorter period or a longer gap.")

    warning = None
    try:
        latest_past = max((day for _, day in planned if day <= today()), default=None)
        prices = nav_service.history(plan.scheme_code, until=latest_past)
    except SourceUnavailable as exc:
        prices, warning = PriceSeries([]), f"{exc.message} Past purchases will be added once it is back."
    return [_planned_date(plan, prices, index, day) for index, day in planned], prices, warning


def _planned_date(plan: SipPlan, prices: PriceSeries, index: int, day: date) -> PlannedDate:
    is_past = day <= today()
    result = PlannedDate(
        sequence=index, date=day, selected=not _is_skipped_by_default(day, plan.interval_unit), is_past=is_past
    )
    if not result.selected:
        result.note = "Weekend"
    if prices and day < prices.first_date:
        result.selected, result.note = False, "Before the fund's first NAV"
    elif is_past and prices:
        found = prices.on_or_after(day)
        if found is None:
            result.note = "NAV not published yet"
        else:
            result.nav_date, result.nav = found
            result.units = (plan.amount / result.nav).quantize(UNIT)
    return result


# ---------- Creating and posting ----------


def _installments_of(db: Session, details: SipCreate) -> list[SipInstallments]:
    """The schedule with the user's changes, and the purchases they put in between."""
    planned, _, _ = _plan_dates(db, details)
    changes = {item.sequence: item for item in details.changed}
    if changes.keys() - {item.sequence for item in planned}:
        raise InvalidRequest("The plan has changed since the dates were shown. Go back and look at them again.")
    rows = [(item.sequence, changes.get(item.sequence, item)) for item in planned]
    # Numbers below zero never get in the way of the schedule, which counts up
    rows += [(-place, item) for place, item in enumerate(details.added, start=1)]
    return [_installment_from(details, sequence, item) for sequence, item in rows]


def _installment_from(details: SipCreate, sequence: int, item: PlannedDate | AddedDate) -> SipInstallments:
    row = SipInstallments(
        sequence=sequence,
        purchase_date=item.date,
        status="SCHEDULED" if getattr(item, "selected", True) else "SKIPPED",
    )
    if isinstance(item, AddedDate):
        row.amount = item.amount if item.amount != details.amount else None
        row.custom_nav, row.custom_units = item.nav, item.units
    return row


def _check_dates(scheme_code: int, items: list[SipInstallments]) -> None:
    seen: set[date] = set()
    for item in items:
        if item.purchase_date in seen:
            raise InvalidRequest(f"{item.purchase_date:%d %b %Y} is in the list twice")
        seen.add(item.purchase_date)
    chosen = [item for item in items if item.status == "SCHEDULED"]
    if not chosen:
        raise InvalidRequest("Select at least one date")
    _refuse_dates_before_first_nav(scheme_code, [item.purchase_date for item in chosen if item.custom_nav is None])


def create(db: Session, user_id: int, details: SipCreate) -> SipOut:
    account_service.check_link(db, user_id, details.account_id)
    items = _installments_of(db, details)
    _check_dates(details.scheme_code, items)
    open_ended = details.end_date is None and details.installment_count is None
    sip = SIPS(
        user_id=user_id,
        scheme_code=details.scheme_code,
        amount=details.amount,
        frequency=describe(details.interval_count, details.interval_unit, details.start_date, details.repeat_on),
        interval_count=details.interval_count,
        interval_unit=details.interval_unit,
        repeat_on=details.repeat_on,
        sip_day=details.start_date.day,
        start_date=details.start_date,
        end_date=None if open_ended else _last_date(details),
        status="ACTIVE",
        account_id=details.account_id,
    )
    db.add(sip)
    db.flush()
    for item in items:
        item.sip_id = sip.id
    db.add_all(items)
    db.flush()
    _post_due(db, sip)
    db.commit()
    return get(db, user_id, sip.id)


def _refuse_dates_before_first_nav(scheme_code: int, days: list[date]) -> None:
    prices = nav_service.history_or_empty(scheme_code)
    if days and prices and min(days) < prices.first_date:
        raise InvalidRequest(f"{min(days):%d %b %Y} is before this fund's first NAV on {prices.first_date:%d %b %Y}")


def _post_due(db: Session, sip: SIPS) -> int:
    """Post every date that has come up. Safe to repeat. The caller commits.

    A paused SIP still posts purchases from before the pause that were waiting for their NAV.
    """
    lock_user(db, sip.user_id)  # a second run waits here, and then finds nothing left to post
    until = min(today(), sip.paused_on) if sip.status == "PAUSED" and sip.paused_on else today()
    due = db.scalars(
        select(SipInstallments)
        .where(
            SipInstallments.sip_id == sip.id,
            SipInstallments.status == "SCHEDULED",
            SipInstallments.purchase_date <= until,
        )
        .order_by(SipInstallments.purchase_date)
        .execution_options(populate_existing=True)
    ).all()
    return _post(db, sip, due)


def _post(
    db: Session, sip: SIPS, due: Sequence[SipInstallments], paid_from: dict[int, int | None] | None = None
) -> int:
    """Turn purchases into transactions. Those without a NAV yet stay scheduled.

    `paid_from` has the accounts of purchases that are posted again, by installment.
    """
    if not due:
        return 0
    try:
        prices = nav_service.history(sip.scheme_code, until=max(item.purchase_date for item in due))
    except SourceUnavailable:
        prices = PriceSeries([])  # the next run tries again

    posted = 0
    for item in due:
        found = prices.on_or_after(item.purchase_date) if _has_started(prices, item.purchase_date) else None
        if found is None and item.custom_nav is None:
            continue
        nav_date, nav = found or (item.purchase_date, item.custom_nav)
        nav = item.custom_nav or nav
        amount = item.amount or sip.amount
        txn = Transactions(
            user_id=sip.user_id,
            scheme_code=sip.scheme_code,
            sip_id=sip.id,
            txn_type="BUY",
            txn_date=item.purchase_date,
            nav_date=nav_date,
            amount=amount,
            nav=nav,
            nav_is_custom=item.custom_nav is not None,
            units=item.custom_units or (amount / nav).quantize(UNIT),
            account_id=(paid_from or {}).get(item.id, sip.account_id),
        )
        db.add(txn)
        db.flush()
        item.transaction_id, item.status = txn.id, "POSTED"
        posted += 1
    if posted:
        holding_service.rebuild(db, sip.user_id, sip.scheme_code)
    return posted


def _has_started(prices: PriceSeries, day: date) -> bool:
    return bool(prices) and day >= prices.first_date


def _extend(db: Session, sip: SIPS) -> None:
    """Fill in the schedule of a running SIP up to its end, or a year ahead if it has none."""
    until = min(sip.end_date or date.max, today() + HORIZON)
    rows = db.execute(
        select(SipInstallments.sequence, SipInstallments.purchase_date).where(SipInstallments.sip_id == sip.id)
    ).all()
    next_index = max((row.sequence for row in rows if row.sequence >= 0), default=-1) + 1
    taken = {row.purchase_date for row in rows}
    for index, day in occurrences(
        sip.start_date, sip.interval_count, sip.interval_unit, until, next_index, sip.repeat_on
    ):
        if day not in taken:
            status = "SKIPPED" if _is_skipped_by_default(day, sip.interval_unit) else "SCHEDULED"
            db.add(SipInstallments(sip_id=sip.id, sequence=index, purchase_date=day, status=status))
    db.flush()


def run_all(db: Session) -> int:
    """The daily job: extend every running SIP and post what is due."""
    posted = 0
    for sip_id in db.scalars(select(SIPS.id)).all():
        try:
            sip = db.get(SIPS, sip_id)
            if sip.status == "ACTIVE":
                _extend(db, sip)
            posted += _post_due(db, sip)
            db.commit()
        except Exception:  # one broken SIP must not stop everybody else's
            db.rollback()
            log.exception("Could not process SIP %s", sip_id)
    return posted


# ---------- Reading ----------


def _find(db: Session, user_id: int, sip_id: int) -> SIPS:
    sip = db.get(SIPS, sip_id)
    if sip is None or sip.user_id != user_id:
        raise NotFound("SIP not found")
    return sip


def positions(db: Session, user_id: int, sip_id: int | None = None) -> list[Position]:
    """Each SIP on its own, as if nothing was sold. A sale can't be tied to one SIP."""
    query = (
        select(Transactions, Mutual_Funds)
        .join(Mutual_Funds, Mutual_Funds.scheme_code == Transactions.scheme_code)
        .where(Transactions.user_id == user_id, Transactions.sip_id.is_not(None))
        .order_by(Transactions.sip_id)
    )
    if sip_id is not None:
        query = query.where(Transactions.sip_id == _find(db, user_id, sip_id).id)
    groups: dict[int, tuple[Mutual_Funds, list[Transactions]]] = {}
    for txn, fund in db.execute(query):
        groups.setdefault(txn.sip_id, (fund, []))[1].append(txn)
    result = []
    for key, (fund, transactions) in groups.items():
        position = holding_service.build_position(fund, transactions)
        position.asset_type, position.ref = "SIP", str(key)
        result.append(position)
    return result


def list_all(db: Session, user_id: int) -> list[SipOut]:
    """Every SIP, the newest first."""
    sips = db.scalars(select(SIPS).where(SIPS.user_id == user_id).order_by(SIPS.id.desc())).all()
    return _summaries(db, sips, positions(db, user_id))


def list_page(db: Session, user_id: int, paging: PageRequest) -> SipPage:
    page = cut(list_all(db, user_id), paging)
    any_bought = db.scalar(
        select(Transactions.id).where(Transactions.user_id == user_id, Transactions.sip_id.is_not(None)).limit(1)
    )
    return SipPage(total=page.total, items=page.items, any_bought=any_bought is not None)


def _summaries(db: Session, sips: Sequence[SIPS], held: list[Position]) -> list[SipOut]:
    by_ref = {position.ref: position for position in held}
    counts: dict[int, dict[str, int]] = defaultdict(dict)
    next_dates: dict[int, date] = {}
    rows = db.execute(
        select(
            SipInstallments.sip_id,
            SipInstallments.status,
            func.count(SipInstallments.id),
            func.min(SipInstallments.purchase_date).filter(SipInstallments.purchase_date > today()),
        )
        .where(SipInstallments.sip_id.in_([sip.id for sip in sips]))
        .group_by(SipInstallments.sip_id, SipInstallments.status)
    )
    for key, status, count, first in rows:
        counts[key][status] = count
        if status == "SCHEDULED" and first is not None:
            next_dates[key] = first
    return [
        SipOut(**_summary(db, sip, counts[sip.id], next_dates.get(sip.id), by_ref.get(str(sip.id)))) for sip in sips
    ]


def _summary(db: Session, sip: SIPS, counts: dict[str, int], next_date: date | None, held: Position | None) -> dict:
    finished = sip.status == "ACTIVE" and not counts.get("SCHEDULED") and sip.end_date is not None
    return {
        "id": sip.id,
        "scheme_code": sip.scheme_code,
        "scheme_name": db.get(Mutual_Funds, sip.scheme_code).full_name,
        "amount": sip.amount,
        "frequency": sip.frequency or describe(sip.interval_count, sip.interval_unit, sip.start_date, sip.repeat_on),
        "interval_count": sip.interval_count,
        "interval_unit": sip.interval_unit,
        "repeat_on": sip.repeat_on,
        "start_date": sip.start_date,
        "end_date": sip.end_date,
        "status": "FINISHED" if finished else sip.status,
        "next_date": next_date if sip.status == "ACTIVE" else None,
        "posted_count": counts.get("POSTED", 0),
        "scheduled_count": counts.get("SCHEDULED", 0),
        "skipped_count": counts.get("SKIPPED", 0),
        "invested": held.invested if held else Decimal(0),
        "units": held.units if held else Decimal(0),
        "value": held.value if held else Decimal(0),
        "account_id": sip.account_id,
        "account_name": db.get(Accounts, sip.account_id).name if sip.account_id else None,
    }


def get(db: Session, user_id: int, sip_id: int) -> SipOut:
    [result] = _summaries(db, [_find(db, user_id, sip_id)], positions(db, user_id, sip_id))
    return result


def installments(db: Session, user_id: int, sip_id: int, upcoming: bool, paging: PageRequest) -> InstallmentPage:
    """Purchases after today, nearest first, or those up to today, newest first."""
    sip = _find(db, user_id, sip_id)
    day = SipInstallments.purchase_date
    mine = SipInstallments.sip_id == sip_id
    wanted = (mine, day > today() if upcoming else day <= today())
    rows = db.execute(
        select(SipInstallments, Transactions)
        .outerjoin(Transactions, Transactions.id == SipInstallments.transaction_id)
        .where(*wanted)
        .order_by(day if upcoming else day.desc())
        .limit(paging.limit)
        .offset(paging.offset)
    ).all()
    first, last = db.execute(select(func.min(day), func.max(day)).where(mine)).one()
    shown = [item.purchase_date for item, _ in rows]
    return InstallmentPage(
        total=db.scalar(select(func.count(SipInstallments.id)).where(*wanted)),
        items=[_installment(sip, item, txn) for item, txn in rows],
        before=db.scalar(select(func.max(day)).where(mine, day < min(shown))) if shown else None,
        after=db.scalar(select(func.min(day)).where(mine, day > max(shown))) if shown else None,
        first=first,
        last=last,
    )


def _installment(sip: SIPS, item: SipInstallments, txn: Transactions | None) -> InstallmentOut:
    waiting = item.status == "SCHEDULED" and item.purchase_date <= today()
    return InstallmentOut(
        id=item.id,
        sequence=item.sequence,
        date=txn.txn_date if txn else item.purchase_date,
        amount=txn.amount if txn else item.amount or sip.amount,
        status="WAITING" if waiting else "FAILED" if item.is_failed else item.status,
        transaction_id=item.transaction_id,
        nav=txn.nav if txn else item.custom_nav,
        nav_is_custom=txn.nav_is_custom if txn else item.custom_nav is not None,
        units_are_custom=item.custom_units is not None,
        nav_date=txn.nav_date if txn else None,
        units=txn.units if txn else item.custom_units,
    )


def due_until(db: Session, user_id: int, until: date, since: date | None = None) -> list[DuePayment]:
    """Purchases from today (or `since`) on that are not in the portfolio yet, the soonest first."""
    rows = db.execute(
        select(SIPS, SipInstallments, Mutual_Funds)
        .join(SipInstallments, SipInstallments.sip_id == SIPS.id)
        .join(Mutual_Funds, Mutual_Funds.scheme_code == SIPS.scheme_code)
        .where(
            SIPS.user_id == user_id,
            SIPS.status == "ACTIVE",
            SipInstallments.status == "SCHEDULED",
            SipInstallments.purchase_date.between(since or today(), until),
        )
        .order_by(SipInstallments.purchase_date, SIPS.id)
    )
    return [
        DuePayment(str(sip.id), fund.full_name, item.purchase_date, item.amount or sip.amount, sip.account_id)
        for sip, item, fund in rows
    ]


def without_account(db: Session, user_id: int) -> list[SipOut]:
    """Running SIPs that no account pays yet."""
    return [item for item in list_all(db, user_id) if item.account_id is None and item.status in ("ACTIVE", "PAUSED")]


# ---------- Changing ----------


def change(db: Session, user_id: int, sip_id: int, details: SipChange) -> SipOut:
    """A new amount applies from the next purchase on. Past purchases keep theirs."""
    lock_user(db, user_id)
    sip = _find(db, user_id, sip_id)
    if sip.status == "STOPPED":
        raise Conflict("This SIP was stopped. Create a new one instead.")
    if details.amount is not None:
        sip.amount = details.amount
    if "account_id" in details.model_fields_set:
        _pay_from(db, sip, details.account_id)
    if "end_date" in details.model_fields_set:
        if details.end_date is not None and details.end_date < max(sip.start_date, today()):
            raise InvalidRequest("Pick an end date from today on, or stop the SIP")
        sip.end_date = details.end_date
        if details.end_date is not None:
            db.execute(
                delete(SipInstallments).where(
                    SipInstallments.sip_id == sip_id,
                    SipInstallments.status != "POSTED",
                    SipInstallments.purchase_date > details.end_date,
                )
            )
    if details.status is not None:
        _change_status(db, sip, details.status)
    if sip.status == "ACTIVE":
        _extend(db, sip)
    _post_due(db, sip)
    db.commit()
    return get(db, user_id, sip_id)


def _pay_from(db: Session, sip: SIPS, account_id: int | None) -> None:
    """From now on, or no account any more. Past purchases without one get this one, and the others keep theirs."""
    account_service.check_link(db, sip.user_id, account_id, sip.account_id)
    sip.account_id = account_id
    no_account = Transactions.sip_id == sip.id, Transactions.account_id.is_(None)
    db.execute(update(Transactions).where(*no_account).values(account_id=account_id))


def _change_status(db: Session, sip: SIPS, status: str) -> None:
    unposted = update(SipInstallments).where(SipInstallments.sip_id == sip.id, SipInstallments.status == "SCHEDULED")
    if status == "STOPPED":
        since = sip.paused_on if sip.status == "PAUSED" and sip.paused_on else today()
        db.execute(unposted.where(SipInstallments.purchase_date > since).values(status="SKIPPED"))
        sip.end_date = min(sip.end_date or today(), today())
    elif status == "PAUSED" and sip.status == "ACTIVE":
        sip.paused_on = today()
    elif status == "ACTIVE" and sip.status == "PAUSED":
        # Nothing was invested while it was paused.
        missed = SipInstallments.purchase_date.between(sip.paused_on + timedelta(days=1), today() - timedelta(days=1))
        db.execute(unposted.where(missed).values(status="SKIPPED"))
        sip.paused_on = None
    sip.status = status


def change_installment(
    db: Session, user_id: int, sip_id: int, installment_id: int, details: InstallmentChange
) -> SipOut:
    """Move, re-price, skip or bring back one purchase."""
    lock_user(db, user_id)
    sip = _find(db, user_id, sip_id)
    [item] = _installments(db, sip, [installment_id])
    if details.date is not None and details.date != item.purchase_date:
        if (details.nav if "nav" in details.model_fields_set else item.custom_nav) is None:
            _refuse_dates_before_first_nav(sip.scheme_code, [details.date])
        _refuse_taken(db, sip_id, details.date)
        _refuse_if_stopped(sip, item, details)
        item.purchase_date = details.date
    _apply(db, sip, [item], details)
    return get(db, user_id, sip_id)


def add_installment(db: Session, user_id: int, sip_id: int, details: AddedDate) -> SipOut:
    """Put a purchase between the others. They all stay as they are."""
    lock_user(db, user_id)
    sip = _find(db, user_id, sip_id)
    if sip.status == "STOPPED" and details.date > today():
        raise Conflict("This SIP was stopped, so it can't buy anything later")
    if details.nav is None:
        _refuse_dates_before_first_nav(sip.scheme_code, [details.date])
    _refuse_taken(db, sip_id, details.date)
    lowest = db.scalar(select(func.min(SipInstallments.sequence)).where(SipInstallments.sip_id == sip_id))
    item = SipInstallments(
        sip_id=sip_id,
        sequence=min(lowest or 0, 0) - 1,
        purchase_date=details.date,
        amount=details.amount if details.amount != sip.amount else None,
        custom_nav=details.nav,
        custom_units=details.units,
        status="SCHEDULED",
    )
    db.add(item)
    db.flush()
    if details.date <= today():
        _post(db, sip, [item])
    db.commit()
    return get(db, user_id, sip_id)


def _refuse_taken(db: Session, sip_id: int, day: date) -> None:
    clash = select(SipInstallments.id).where(SipInstallments.sip_id == sip_id, SipInstallments.purchase_date == day)
    if db.scalar(clash) is not None:
        raise Conflict(f"This SIP already has a purchase on {day:%d %b %Y}")


def change_installments(db: Session, user_id: int, sip_id: int, details: InstallmentsChange) -> SipOut:
    """The same new amount, price or status for many purchases. Either all of them change or none."""
    lock_user(db, user_id)
    sip = _find(db, user_id, sip_id)
    _apply(db, sip, _installments(db, sip, details.ids), details)
    return get(db, user_id, sip_id)


def _installments(db: Session, sip: SIPS, ids: list[int]) -> list[SipInstallments]:
    found = db.scalars(
        select(SipInstallments)
        .where(SipInstallments.sip_id == sip.id, SipInstallments.id.in_(ids))
        .order_by(SipInstallments.purchase_date)
        .execution_options(populate_existing=True)
    ).all()
    if len(found) < len(set(ids)):
        raise NotFound("Purchase not found")
    return list(found)


def _refuse_if_stopped(sip: SIPS, item: SipInstallments, details: InstallmentValues) -> None:
    """A stopped SIP buys nothing more, but what it already bought can still be corrected."""
    if sip.status == "STOPPED" and item.transaction_id is None and details.skipped is not True:
        raise Conflict("This SIP was stopped, so its open dates can't be changed")


def _apply(db: Session, sip: SIPS, items: list[SipInstallments], details: InstallmentValues) -> None:
    """Change the purchases and commit. Posted ones are taken back and posted again."""
    given = details.model_fields_set
    posted = [item.transaction_id for item in items if item.transaction_id is not None]
    paid = {txn.id: txn for txn in db.scalars(select(Transactions).where(Transactions.id.in_(posted)))}
    paid_from = {item.id: paid[item.transaction_id].account_id for item in items if item.transaction_id is not None}
    for item in items:
        _refuse_if_stopped(sip, item, details)
        if details.amount is not None:
            item.amount = details.amount
        elif item.transaction_id is not None:
            item.amount = paid[item.transaction_id].amount  # the SIP's own amount may have changed since
        if "nav" in given:
            item.custom_nav = details.nav
        if "units" in given:
            item.custom_units = details.units
        elif details.amount is not None or "nav" in given:
            item.custom_units = None  # they no longer fit
        if item.transaction_id is not None:
            item.transaction_id = None
            item.status = "SCHEDULED"
        if details.skipped is not None:
            item.status = "SKIPPED" if details.skipped else "SCHEDULED"
            item.is_failed = details.failed
    db.flush()
    if posted:
        db.execute(delete(Transactions).where(Transactions.id.in_(posted)))
    _post(db, sip, [item for item in items if item.status == "SCHEDULED" and item.purchase_date <= today()], paid_from)
    if posted:
        holding_service.rebuild(db, sip.user_id, sip.scheme_code)
    db.commit()


def remove(db: Session, user_id: int, sip_id: int, with_transactions: bool) -> None:
    """Delete the plan. Its purchases stay in the portfolio unless asked otherwise."""
    lock_user(db, user_id)
    sip = _find(db, user_id, sip_id)
    mine = Transactions.sip_id == sip_id
    db.execute(delete(SipInstallments).where(SipInstallments.sip_id == sip_id))
    if with_transactions:
        db.execute(delete(Transactions).where(mine))
    else:
        db.execute(update(Transactions).where(mine).values(sip_id=None))
    db.delete(sip)
    holding_service.rebuild(db, user_id, sip.scheme_code)
    db.commit()

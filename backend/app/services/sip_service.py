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
from app.models import SIPS, Mutual_Funds, SipInstallments, Transactions
from app.schemas.sips import (
    LATEST,
    InstallmentChange,
    InstallmentOut,
    PlannedDate,
    SipChange,
    SipCreate,
    SipDetail,
    SipOut,
    SipPlan,
    SipPreview,
)
from app.services import fund_service, holding_service, nav_service
from app.services.contracts import Position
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
            last = occurrence(plan.start_date, plan.interval_count, plan.interval_unit, plan.installment_count - 1)
        except (OverflowError, ValueError):
            last = date.max
        if last > LATEST:
            raise InvalidRequest("That many purchases would run past the year 2100")
        return last
    return plan.end_date or max(today(), plan.start_date) + HORIZON


def _is_skipped_by_default(day: date, unit: str) -> bool:
    """A daily SIP doesn't buy on weekends. Otherwise Monday would get three purchases."""
    return unit == "DAY" and day.weekday() >= 5


def preview(db: Session, plan: SipPlan) -> SipPreview:
    """The full list of purchase dates, for the user to pick from and change."""
    fund_service.get(db, plan.scheme_code)
    last = _last_date(plan)
    shortest = plan.interval_count * {"DAY": 1, "WEEK": 7, "MONTH": 28, "YEAR": 365}[plan.interval_unit]
    if (last - plan.start_date).days / shortest > MAX_DATES * 1.1:
        raise InvalidRequest(f"That makes more than {MAX_DATES} purchases. Pick a shorter period or a longer gap.")
    planned = occurrences(plan.start_date, plan.interval_count, plan.interval_unit, last)
    if len(planned) > MAX_DATES:
        raise InvalidRequest(f"That makes more than {MAX_DATES} purchases. Pick a shorter period or a longer gap.")

    warning = None
    try:
        latest_past = max((day for _, day in planned if day <= today()), default=None)
        prices = nav_service.history(plan.scheme_code, until=latest_past)
    except SourceUnavailable as exc:
        prices, warning = PriceSeries([]), f"{exc.message} Past purchases will be added once it is back."
    return SipPreview(
        frequency=describe(plan.interval_count, plan.interval_unit),
        dates=[_planned_date(plan, prices, index, day) for index, day in planned],
        first_nav_date=prices.first_date,
        warning=warning,
    )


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


def create(db: Session, user_id: int, details: SipCreate) -> SipDetail:
    fund_service.get(db, details.scheme_code)
    _refuse_dates_before_first_nav(details.scheme_code, [item.date for item in details.dates if item.selected])
    open_ended = details.end_date is None and details.installment_count is None
    sip = SIPS(
        user_id=user_id,
        scheme_code=details.scheme_code,
        amount=details.amount,
        frequency=describe(details.interval_count, details.interval_unit),
        interval_count=details.interval_count,
        interval_unit=details.interval_unit,
        sip_day=details.start_date.day,
        start_date=details.start_date,
        end_date=None if open_ended else _last_date(details),
        status="ACTIVE",
    )
    db.add(sip)
    db.flush()
    db.add_all(
        SipInstallments(
            sip_id=sip.id,
            sequence=item.sequence,
            purchase_date=item.date,
            status="SCHEDULED" if item.selected else "SKIPPED",
        )
        for item in details.dates
    )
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


def _post(db: Session, sip: SIPS, due: Sequence[SipInstallments]) -> int:
    """Turn purchases into transactions. Those without a NAV yet stay scheduled."""
    if not due:
        return 0
    try:
        prices = nav_service.history(sip.scheme_code, until=max(item.purchase_date for item in due))
    except SourceUnavailable:
        return 0  # the next run tries again

    posted = 0
    for item in due:
        found = prices.on_or_after(item.purchase_date)
        if found is None or item.purchase_date < prices.first_date:
            continue
        nav_date, nav = found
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
            units=(amount / nav).quantize(UNIT),
        )
        db.add(txn)
        db.flush()
        item.transaction_id, item.status = txn.id, "POSTED"
        posted += 1
    if posted:
        holding_service.rebuild(db, sip.user_id, sip.scheme_code)
    return posted


def _extend(db: Session, sip: SIPS) -> None:
    """Fill in the schedule of a running SIP up to its end, or a year ahead if it has none."""
    until = min(sip.end_date or date.max, today() + HORIZON)
    rows = db.execute(
        select(SipInstallments.sequence, SipInstallments.purchase_date).where(SipInstallments.sip_id == sip.id)
    ).all()
    next_index = max((row.sequence for row in rows), default=-1) + 1
    taken = {row.purchase_date for row in rows}
    for index, day in occurrences(sip.start_date, sip.interval_count, sip.interval_unit, until, next_index):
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
    sips = db.scalars(select(SIPS).where(SIPS.user_id == user_id).order_by(SIPS.id.desc())).all()
    by_ref = {position.ref: position for position in positions(db, user_id)}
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
        "scheme_name": db.get(Mutual_Funds, sip.scheme_code).scheme_name,
        "amount": sip.amount,
        "frequency": sip.frequency or describe(sip.interval_count, sip.interval_unit),
        "interval_count": sip.interval_count,
        "interval_unit": sip.interval_unit,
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
    }


def get(db: Session, user_id: int, sip_id: int) -> SipDetail:
    sip = _find(db, user_id, sip_id)
    rows = db.execute(
        select(SipInstallments, Transactions)
        .outerjoin(Transactions, Transactions.id == SipInstallments.transaction_id)
        .where(SipInstallments.sip_id == sip_id)
        .order_by(SipInstallments.purchase_date)
    ).all()
    counts: dict[str, int] = defaultdict(int)
    for item, _ in rows:
        counts[item.status] += 1
    upcoming = (item.purchase_date for item, _ in rows if item.status == "SCHEDULED" and item.purchase_date > today())
    next_date = next(upcoming, None)
    held = next(iter(positions(db, user_id, sip_id)), None)
    return SipDetail(
        **_summary(db, sip, counts, next_date, held),
        installments=[_installment(sip, item, txn) for item, txn in rows],
    )


def _installment(sip: SIPS, item: SipInstallments, txn: Transactions | None) -> InstallmentOut:
    waiting = item.status == "SCHEDULED" and item.purchase_date <= today()
    return InstallmentOut(
        id=item.id,
        sequence=item.sequence,
        date=txn.txn_date if txn else item.purchase_date,
        amount=txn.amount if txn else item.amount or sip.amount,
        status="WAITING" if waiting else item.status,
        transaction_id=item.transaction_id,
        nav=txn.nav if txn else None,
        nav_date=txn.nav_date if txn else None,
        units=txn.units if txn else None,
    )


# ---------- Changing ----------


def change(db: Session, user_id: int, sip_id: int, details: SipChange) -> SipDetail:
    """A new amount applies from the next purchase on. Past purchases keep theirs."""
    lock_user(db, user_id)
    sip = _find(db, user_id, sip_id)
    if sip.status == "STOPPED":
        raise Conflict("This SIP was stopped. Create a new one instead.")
    if details.amount is not None:
        sip.amount = details.amount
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
) -> SipDetail:
    """Move, re-price, skip or bring back one purchase. A posted one is taken back and posted again."""
    lock_user(db, user_id)
    sip = _find(db, user_id, sip_id)
    item = db.get(SipInstallments, installment_id, populate_existing=True)
    if item is None or item.sip_id != sip_id:
        raise NotFound("Purchase not found")
    if sip.status == "STOPPED" and details.skipped is not True:
        raise Conflict("This SIP was stopped, so its dates can't be changed")
    if details.date is not None and details.date != item.purchase_date:
        _refuse_dates_before_first_nav(sip.scheme_code, [details.date])
        clash = select(SipInstallments.id).where(
            SipInstallments.sip_id == sip_id, SipInstallments.purchase_date == details.date
        )
        if db.scalar(clash) is not None:
            raise Conflict(f"This SIP already has a purchase on {details.date:%d %b %Y}")
        item.purchase_date = details.date
    if details.amount is not None:
        item.amount = details.amount

    was_posted = item.transaction_id is not None
    if was_posted:
        old = db.get(Transactions, item.transaction_id)
        item.transaction_id = None
        db.flush()
        db.delete(old)
    if details.skipped is not None:
        item.status = "SKIPPED" if details.skipped else "SCHEDULED"
    elif was_posted:
        item.status = "SCHEDULED"
    db.flush()
    if item.status == "SCHEDULED" and item.purchase_date <= today():
        _post(db, sip, [item])
    if was_posted:
        holding_service.rebuild(db, user_id, sip.scheme_code)
    db.commit()
    return get(db, user_id, sip_id)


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

"""SIPs: planning the dates, posting them as transactions, and changing them later."""

import logging
from collections import defaultdict
from collections.abc import Iterable, Sequence
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from app.calculations import entry_load
from app.calculations.ledger import Ledger
from app.calculations.price_series import PriceSeries
from app.calculations.schedule import describe, occurrence, occurrences
from app.core.errors import Conflict, InvalidRequest, NotFound, SourceUnavailable, about
from app.models import SIPS, Accounts, Mutual_Funds, SipInstallments, Stocks, StockTransactions, Transactions
from app.schemas.ids import RowId
from app.schemas.pages import PageRequest, cut
from app.schemas.schedule import LaterOut
from app.schemas.sips import (
    LATEST,
    AddedDate,
    InstallmentChange,
    InstallmentOut,
    InstallmentPage,
    InstallmentsChange,
    InstallmentValues,
    NewSchedule,
    PlannedDate,
    SipChange,
    SipCreate,
    SipDetail,
    SipKind,
    SipOut,
    SipPage,
    SipPlan,
    SipPreview,
)
from app.schemas.trades import TradeTotals
from app.services import account_service, activity_recorder, sip_assets, trade_service, voice_request_service
from app.services.contracts import DuePayment, Position
from app.services.kept_reads import kept_assets
from app.services.sip_assets import Asset, Bought
from app.services.transaction_service import lock_user
from app.utils.dates import today

log = logging.getLogger(__name__)

# A SIP without an end keeps this much of its schedule filled in.
HORIZON = timedelta(days=365)
MAX_DATES = 3000
SKIPPED_SHOWN = 5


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
    """The purchases up to today, newest first, for the user to pick from and change."""
    asset = sip_assets.of_plan(db, plan)
    plan.quantity = asset.closest(plan.quantity)
    dates, prices, warning = plan_dates(plan, asset)
    past = [item for item in dates if item.is_past]
    newest_first = past[::-1]
    page = cut(newest_first, paging)
    chosen = [item for item in dates if item.selected]
    costs = [(item, _past_cost(plan, asset, item)) for item in chosen if item.is_past]
    return SipPreview(
        total=page.total,
        items=page.items,
        frequency=describe(plan.interval_count, plan.interval_unit, plan.start_date, plan.repeat_on),
        quantity=plan.quantity,
        selected=len(chosen),
        selected_past=sum(item.is_past for item in chosen),
        past_amount=sum((cost for _, cost in costs), Decimal(0)),
        past_invested=sum((cost - asset.charges(cost, item.nav_date or item.date) for item, cost in costs), Decimal(0)),
        first=dates[0],
        next_date=dates[len(past)].date if len(past) < len(dates) else None,
        last_past_date=past[-1].date if past else None,
        last_date=dates[-1].date,
        before=newest_first[end].date if (end := paging.offset + paging.limit) < len(past) else None,
        after=newest_first[paging.offset - 1].date if 0 < paging.offset <= len(past) else None,
        first_nav_date=prices.first_date,
        warning=warning,
    )


def _past_cost(plan: SipPlan, asset: Asset, item: PlannedDate) -> Decimal:
    """The price decides what a quantity costs, and what whole shares do."""
    if item.nav is not None and (plan.quantity is not None or asset.symbol is not None):
        return asset.cost(item.units, item.nav, item.nav_date)
    return plan.amount or Decimal(0)


def plan_dates(plan: SipPlan, asset: Asset) -> tuple[list[PlannedDate], PriceSeries, str | None]:
    """The whole schedule, the prices and what the user should know about them."""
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
        prices = asset.prices(until=latest_past)
    except SourceUnavailable as exc:
        prices, warning = PriceSeries([]), f"{exc.message} Past purchases will be added once it is back."
    if prices and plan.amount and not asset.units(plan.amount, prices.prices[-1]):
        warning = sip_assets.too_little(asset, plan.amount, prices.prices[-1])
    return [_planned_date(plan, asset, prices, index, day) for index, day in planned], prices, warning


def _planned_date(plan: SipPlan, asset: Asset, prices: PriceSeries, index: int, day: date) -> PlannedDate:
    is_past = day <= today()
    result = PlannedDate(
        sequence=index, date=day, selected=not _is_skipped_by_default(day, plan.interval_unit), is_past=is_past
    )
    if not result.selected:
        result.note = "Weekend"
    if prices and day < prices.first_date:
        result.selected, result.note = False, f"Before the {asset.noun}'s first {asset.price_noun}"
    elif is_past and prices:
        found = prices.on_or_after(day)
        if found is None:
            result.note = f"{asset.price_title} not published yet"
        else:
            result.nav_date, result.nav = found
            result.note = result.note or asset.note(result.nav_date)
            result.units = plan.quantity or asset.units(plan.amount, result.nav, result.nav_date)
            if not result.units:
                result.selected, result.note = False, f"Not enough for {asset.one}"
    return result


# ---------- Creating and posting ----------


def _installments_of(details: SipCreate, asset: Asset) -> list[SipInstallments]:
    """The schedule with the user's changes, and the purchases they put in between."""
    planned, _, _ = plan_dates(details, asset)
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
        row.custom_invested = item.invested
        row.custom_nav = item.nav
        row.custom_units = item.units if item.units != details.quantity or item.amount else None
    return row


def _check_dates(asset: Asset, items: list[SipInstallments], end: date | None) -> None:
    seen: set[date] = set()
    for item in items:
        if item.purchase_date in seen:
            raise InvalidRequest(f"{item.purchase_date:%d %b %Y} is in the list twice")
        seen.add(item.purchase_date)
        item.custom_units = asset.closest(item.custom_units)
        asset.check_invested(item.custom_invested)
    chosen = [item for item in items if item.status == "SCHEDULED"]
    if not chosen:
        raise InvalidRequest("Select at least one date")
    _refuse_after_end(end, max(item.purchase_date for item in chosen))
    _refuse_dates_before_first_price(asset, [item.purchase_date for item in chosen if item.custom_nav is None])


def _checked(details: SipCreate, asset: Asset) -> tuple[list[SipInstallments], list[SipInstallments], date | None]:
    """The whole schedule as the user left it, the purchases that are due by now, and its end."""
    details.quantity = asset.closest(details.quantity)
    items = _installments_of(details, asset)
    open_ended = details.end_date is None and details.installment_count is None
    end = None if open_ended else _last_date(details)
    _check_dates(asset, items, end)
    return items, sorted((item for item in items if _is_due(item)), key=lambda item: item.purchase_date), end


def totals(db: Session, user_id: int, details: SipCreate) -> TradeTotals:
    """What the user will have once this SIP is created. Nothing is saved."""
    asset = sip_assets.of_plan(db, details)
    try:
        _, due, _ = _checked(details, asset)
    except InvalidRequest as problem:
        return trade_service.refused(problem.message)
    prices = _prices_for(asset, due)
    sip = SIPS(user_id=user_id, amount=details.amount, quantity=details.quantity)
    bought = []
    for item in due:
        if (found := _price_of(prices, item)) is None:
            continue
        if problem := asset.overspent(sip, item, found[1], found[0]):
            return trade_service.refused(problem)
        if txn := asset.buy(sip, item, *found, None):
            bought.append(txn)
    return trade_service.totals(asset, user_id, bought, details.sales)


def create(db: Session, user_id: int, details: SipCreate) -> SipOut:
    account_service.check_link(db, user_id, details.account_id)
    asset = sip_assets.of_plan(db, details)
    items, due, end = _checked(details, asset)
    _prices_for(asset, due)  # fetching newer ones can commit, so that comes before anything is added
    sip = SIPS(
        user_id=user_id,
        **asset.link,
        amount=details.amount,
        quantity=details.quantity,
        price_at=details.price_at,
        price_time=details.price_time,
        entry_load=details.entry_load or None,
        frequency=describe(details.interval_count, details.interval_unit, details.start_date, details.repeat_on),
        interval_count=details.interval_count,
        interval_unit=details.interval_unit,
        repeat_on=details.repeat_on,
        sip_day=details.start_date.day,
        start_date=details.start_date,
        end_date=end,
        status="ACTIVE",
        account_id=details.account_id,
    )
    db.add(sip)
    db.flush()
    for item in items:
        item.sip_id = sip.id
    lock_user(db, user_id)
    _post(db, sip, due, refuses_overspending=True, asset=asset)
    db.add_all(items)  # only now, so that each is written once, with what it became
    if details.sales:
        trade_service.sell(db, asset, user_id, details.sales, details.account_id)
    if details.voice_request_id is not None:
        voice_request_service.mark_saved(db, user_id, details.voice_request_id)
    return _saved(db, sip)


def _is_due(item: SipInstallments) -> bool:
    return item.status == "SCHEDULED" and item.purchase_date <= today()


def _saved(db: Session, sip: SIPS) -> SipOut:
    """Commits, and answers with the SIP as it is now. Reading it first keeps it in the same transaction."""
    db.flush()
    result = get(db, sip.user_id, sip.id)
    db.commit()
    return result


def _refuse_after_end(end: date | None, day: date) -> None:
    if end is not None and day > end:
        raise InvalidRequest(
            f"This SIP ends on {end:%d %b %Y}, so it can't buy on {day:%d %b %Y}. Pick an earlier day or a later end."
        )


def _refuse_dates_before_first_price(asset: Asset, days: list[date]) -> None:
    try:
        prices = asset.prices()
    except SourceUnavailable:
        return
    if days and prices and min(days) < prices.first_date:
        first = f"this {asset.noun}'s first {asset.price_noun} on {prices.first_date:%d %b %Y}"
        raise InvalidRequest(f"{min(days):%d %b %Y} is before {first}")


def _prices_for(asset: Asset, due: Iterable[SipInstallments]) -> PriceSeries:
    try:
        return asset.prices(until=max((item.purchase_date for item in due), default=None))
    except SourceUnavailable:
        return PriceSeries([])  # the next run tries again


def _post_due(db: Session, sip: SIPS) -> int:
    """Post every date that has come up. Safe to repeat. The caller commits.

    A paused SIP still posts purchases from before the pause that were waiting for their price.
    """
    lock_user(db, sip.user_id)  # a second run waits here, and then finds nothing left to post
    until = min(today(), sip.paused_on) if sip.status == "PAUSED" and sip.paused_on else today()
    until = min(until, sip.end_date or until)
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
    db: Session,
    sip: SIPS,
    due: Sequence[SipInstallments],
    paid_from: dict[int, int | None] | None = None,
    is_asked: bool = False,
    refuses_overspending: bool = False,
    asset: Asset | None = None,
) -> int:
    """Turn purchases into transactions. Those without a price yet stay scheduled.

    `paid_from` has the accounts of purchases that are posted again, by installment. An amount that doesn't buy
    a whole share is skipped, or refused if the user asked for this very purchase. Typed units that cost more than
    the amount are refused while somebody is there to correct them, and cut down to what it covers otherwise.
    """
    if not due:
        return 0
    asset = asset or sip_assets.of_sip(db, sip)
    prices = _prices_for(asset, due)

    bought = []
    for item in due:
        if (found := _price_of(prices, item)) is None:
            continue
        price_date, price = found
        if (is_asked or refuses_overspending) and (problem := asset.overspent(sip, item, price, price_date)):
            raise InvalidRequest(problem)
        if txn := asset.buy(sip, item, price_date, price, (paid_from or {}).get(item.id, sip.account_id)):
            bought.append((item, txn))
        elif is_asked:
            raise InvalidRequest(sip_assets.too_little(asset, item.amount or sip.amount, price))
        else:
            item.status = "SKIPPED"
    if bought:
        # All of them at once, because the database can be far away
        db.add_all([txn for _, txn in bought])
        db.flush()
        for item, txn in bought:
            item.status = "POSTED"
            asset.tie(sip, item, txn)
        asset.settle(sip.user_id)
    return len(bought)


def _price_of(prices: PriceSeries, item: SipInstallments) -> tuple[date, Decimal] | None:
    """The day and the price of a purchase, or None while there is neither a published nor a typed one."""
    found = prices.on_or_after(item.purchase_date) if _has_started(prices, item.purchase_date) else None
    if item.custom_nav is not None:
        return found[0] if found else item.purchase_date, item.custom_nav
    return found


def _has_started(prices: PriceSeries, day: date) -> bool:
    return bool(prices) and day >= prices.first_date


def _extend(db: Session, sip: SIPS) -> None:
    """Fill in the schedule of a running SIP up to its end, or a year ahead if it has none."""
    until = min(sip.end_date or date.max, max(today(), sip.start_date) + HORIZON)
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
            with activity_recorder.by_app(db, sip.user_id, "sips.run_all"):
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


@kept_assets
def positions(db: Session, user_id: int, sip_id: int | None = None) -> list[Position]:
    """Each SIP on its own, as if nothing was sold. A sale can't be tied to one SIP."""
    if sip_id is not None:
        public_ids = {sip_id: _find(db, user_id, sip_id).public_id}
    else:
        public_ids = dict(db.execute(select(SIPS.id, SIPS.public_id).where(SIPS.user_id == user_id)).all())
    result = []
    for key, position in sip_assets.positions(db, user_id, sip_id).items():
        position.asset_type, position.ref = "SIP", public_ids[key]
        result.append(position)
    return result


@kept_assets
def list_all(db: Session, user_id: int) -> list[SipOut]:
    """Every SIP, the newest first."""
    sips = db.scalars(select(SIPS).where(SIPS.user_id == user_id).order_by(SIPS.id.desc())).all()
    return _summaries(db, sips, positions(db, user_id))


def list_page(db: Session, user_id: int, paging: PageRequest, kind: SipKind | None = None) -> SipPage:
    found = [sip for sip in list_all(db, user_id) if kind in (None, sip.kind)]
    page = cut(found, paging)
    return SipPage(total=page.total, items=page.items, any_bought=any(sip.posted_count for sip in found))


def _summaries(db: Session, sips: Sequence[SIPS], held: list[Position]) -> list[SipOut]:
    by_ref = {position.ref: position for position in held}
    counts: dict[int, dict[str, int]] = defaultdict(dict)
    next_dates: dict[int, date] = {}
    first_dates: dict[int, date] = {}
    rows = db.execute(
        select(
            SipInstallments.sip_id,
            SipInstallments.status,
            func.count(SipInstallments.id),
            func.min(SipInstallments.purchase_date).filter(SipInstallments.purchase_date > today()),
            func.min(SipInstallments.purchase_date),
        )
        .where(SipInstallments.sip_id.in_([sip.id for sip in sips]))
        .group_by(SipInstallments.sip_id, SipInstallments.status)
    )
    for key, status, count, upcoming, first in rows:
        counts[key][status] = count
        first_dates[key] = min(first, first_dates.get(key, first))
        if status == "SCHEDULED" and upcoming is not None:
            next_dates[key] = upcoming
    result = []
    in_reach = _read_together(db, sips)
    for sip in sips:
        shown = _summary(db, sip, counts[sip.id], next_dates.get(sip.id), by_ref.get(sip.public_id))
        # After a new schedule, the SIP still began with its first purchase
        shown["start_date"] = min(sip.start_date, first_dates.get(sip.id, sip.start_date))
        result.append(SipOut(**shown))
    del in_reach
    return result


def _read_together(db: Session, sips: Sequence[SIPS]) -> list:
    """What the SIPs buy and the accounts that pay them, in one query each. While this list exists, db.get finds
    them without a trip."""
    funds = {sip.scheme_code for sip in sips} - {None}
    shares = {sip.stock_id for sip in sips} - {None}
    payers = {sip.account_id for sip in sips} - {None}
    found = []
    for table, column, wanted in (
        (Mutual_Funds, Mutual_Funds.scheme_code, funds),
        (Stocks, Stocks.id, shares),
        (Accounts, Accounts.id, payers),
    ):
        if wanted:
            found += db.scalars(select(table).where(column.in_(wanted)))
    return found


def _summary(db: Session, sip: SIPS, counts: dict[str, int], next_date: date | None, held: Position | None) -> dict:
    asset = sip_assets.of_sip(db, sip)
    price = asset.latest_price
    is_short = sip.quantity is None and price is not None and not asset.units(sip.amount, price)
    finished = sip.status != "STOPPED" and not counts.get("SCHEDULED") and sip.end_date is not None
    return {
        "id": sip.id,
        "kind": asset.kind,
        "name": asset.name,
        "scheme_code": asset.scheme_code,
        "symbol": asset.symbol,
        "quantity": sip.quantity,
        "amount": sip.amount if sip.quantity is None else asset.cost(sip.quantity, price),
        "warning": sip_assets.too_little(asset, sip.amount, price) if is_short else None,
        "price_at": sip.price_at,
        "price_time": sip.price_time,
        "entry_load": sip.entry_load,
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


def detail(db: Session, user_id: int, sip_id: int) -> SipDetail:
    sip = _find(db, user_id, sip_id)
    asset = sip_assets.of_sip(db, sip)
    holding = asset.holding(user_id)
    price_date, price = holding.price
    next_purchase, skipped = _next_purchase(db, sip) if sip.status == "ACTIVE" else (None, [])
    latest_price = asset.latest_price if sip.quantity else None
    return SipDetail(
        **dict(get(db, user_id, sip_id)),
        held_units=holding.ledger.units,
        average_price=holding.ledger.average_cost or None,
        price=price or None,
        price_date=price_date,
        next_purchase=next_purchase and _installment(asset, sip, next_purchase, None, latest_price),
        skipped_before=[_installment(asset, sip, item, None, latest_price) for item in skipped],
    )


def _next_purchase(db: Session, sip: SIPS) -> tuple[SipInstallments | None, list[SipInstallments]]:
    """The next one that will be made, and the nearest ones before it that the user skipped."""
    day = SipInstallments.purchase_date
    upcoming = select(SipInstallments).where(SipInstallments.sip_id == sip.id, day > today()).order_by(day)
    found = db.scalar(upcoming.where(SipInstallments.status == "SCHEDULED").limit(1))
    before = upcoming.where(SipInstallments.status == "SKIPPED", day < (found.purchase_date if found else date.max))
    if sip.interval_unit == "DAY":
        before = before.where(func.extract("isodow", day) < 6)  # weekends are left out by themselves
    return found, list(db.scalars(before.limit(SKIPPED_SHOWN)))


def installments(db: Session, user_id: int, sip_id: int, upcoming: bool, paging: PageRequest) -> InstallmentPage:
    """Purchases after today, nearest first, or those up to today, newest first."""
    sip = _find(db, user_id, sip_id)
    day = SipInstallments.purchase_date
    mine = SipInstallments.sip_id == sip_id
    wanted = (mine, day > today() if upcoming else day <= today())
    rows = db.scalars(
        select(SipInstallments)
        .where(*wanted)
        .order_by(day if upcoming else day.desc())
        .limit(paging.limit)
        .offset(paging.offset)
    ).all()
    first, last = db.execute(select(func.min(day), func.max(day)).where(mine)).one()
    shown = [item.purchase_date for item in rows]
    asset = sip_assets.of_sip(db, sip)
    bought = asset.bought(rows)
    latest_price = asset.latest_price if sip.quantity else None
    ledger = asset.holding(user_id).ledger if bought else None
    return InstallmentPage(
        total=db.scalar(select(func.count(SipInstallments.id)).where(*wanted)),
        items=[_installment(asset, sip, item, bought.get(item.id), latest_price, ledger) for item in rows],
        before=db.scalar(select(func.max(day)).where(mine, day < min(shown))) if shown else None,
        after=db.scalar(select(func.min(day)).where(mine, day > max(shown))) if shown else None,
        first=first,
        last=last,
    )


def _is_estimate(sip: SIPS, item: SipInstallments) -> bool:
    """A quantity has no amount until its price is known."""
    return sip.quantity is not None and item.amount is None


def _expected(asset: Asset, sip: SIPS, item: SipInstallments, latest_price: Decimal | None) -> Decimal:
    """What a purchase that wasn't made yet will cost."""
    if not _is_estimate(sip, item):
        return item.amount or sip.amount
    return asset.cost(item.custom_units or sip.quantity, item.custom_nav or latest_price, item.purchase_date)


def _invested(asset: Asset, sip: SIPS, item: SipInstallments, bought: Bought | None, amount: Decimal) -> Decimal | None:
    """What is left of the amount for a fund. None for a share, or while the amount is only an estimate."""
    if not asset.has_duty or (bought is None and _is_estimate(sip, item)):
        return None
    if bought is not None:
        return bought.amount - bought.charges
    return item.custom_invested or amount - asset.charges(amount, item.purchase_date)


def _installment(
    asset: Asset,
    sip: SIPS,
    item: SipInstallments,
    bought: Bought | None,
    latest_price: Decimal | None,
    ledger: Ledger | None = None,
) -> InstallmentOut:
    amount = bought.amount if bought else _expected(asset, sip, item, latest_price)
    waiting = item.status == "SCHEDULED" and item.purchase_date <= today()
    trades = Transactions if sip.stock_id is None else StockTransactions
    return InstallmentOut(
        id=item.id,
        sequence=item.sequence,
        date=bought.on if bought else item.purchase_date,
        amount=amount,
        invested=_invested(asset, sip, item, bought, amount),
        invested_is_custom=item.custom_invested is not None,
        status="WAITING" if waiting else "FAILED" if item.is_failed else item.status,
        transaction_id=bought and RowId.of(trades.__tablename__, bought.id),
        nav=bought.price if bought else item.custom_nav,
        nav_is_custom=bought.is_own_price if bought else item.custom_nav is not None,
        units_are_custom=item.custom_units is not None,
        nav_date=bought and bought.price_date,
        units=bought.units if bought else item.custom_units or (sip.quantity if item.amount is None else None),
        held_units=ledger.units_on(bought.price_date or bought.on) if bought and ledger else None,
        is_estimate=bought is None and _is_estimate(sip, item),
    )


def due_until(db: Session, user_id: int, until: date, since: date | None = None) -> list[DuePayment]:
    """Purchases from today (or `since`) on that are not in the portfolio yet, the soonest first."""
    rows = db.execute(
        select(SIPS, SipInstallments, Mutual_Funds, Stocks)
        .join(SipInstallments, SipInstallments.sip_id == SIPS.id)
        .outerjoin(Mutual_Funds, Mutual_Funds.scheme_code == SIPS.scheme_code)
        .outerjoin(Stocks, Stocks.id == SIPS.stock_id)
        .where(
            SIPS.user_id == user_id,
            SIPS.status == "ACTIVE",
            SipInstallments.status == "SCHEDULED",
            SipInstallments.purchase_date.between(since or today(), until),
        )
        .order_by(SipInstallments.purchase_date, SIPS.id)
    )
    assets: dict[int, Asset] = {}  # by SIP, so its price is looked up once
    latest: dict[int, Decimal | None] = {}
    result = []
    for sip, item, fund, stock in rows:
        if sip.id not in assets:
            assets[sip.id] = sip_assets.of_sip(db, sip)
            latest[sip.id] = assets[sip.id].latest_price if sip.quantity is not None else None
        result.append(
            DuePayment(
                sip.public_id,
                fund.full_name if fund else stock.name,
                item.purchase_date,
                _expected(assets[sip.id], sip, item, latest[sip.id]),
                sip.account_id,
                _is_estimate(sip, item),
                fund.fund_house if fund else stock.name,
            )
        )
    return result


def without_account(db: Session, user_id: int) -> list[SipOut]:
    """Running SIPs that no account pays yet."""
    return [item for item in list_all(db, user_id) if item.account_id is None and item.status in ("ACTIVE", "PAUSED")]


# ---------- Changing ----------


def change(db: Session, user_id: int, sip_id: int, details: SipChange) -> SipOut:
    """A new amount or quantity applies from the next purchase on. Past purchases keep theirs.

    A new time of day also counts for the past ones, so that all purchases of a SIP follow the same rule.
    """
    lock_user(db, user_id)
    sip = _find(db, user_id, sip_id)
    _apply(db, sip, details)
    _post_due(db, sip)
    return _saved(db, sip)


def change_many(db: Session, user_id: int, wanted: dict[int, SipChange]) -> None:
    """Changes several SIPs together. The caller has locked the user, and commits."""
    sips = db.scalars(select(SIPS).where(SIPS.user_id == user_id, SIPS.id.in_(wanted))).all()
    if len(sips) < len(wanted):
        raise NotFound("SIP not found")
    in_reach = _read_together(db, sips)
    resized = [sip.id for sip in sips if {"amount", "quantity"} & wanted[sip.id].model_fields_set]
    _remember_sizes(db, resized)
    replanned = []
    for sip in sips:
        details = wanted[sip.id]
        with about(sip_assets.of_sip(db, sip).name):
            if details.model_fields_set <= {"amount", "quantity", "price_time"}:  # the dates stay
                _refuse_stopped(sip)
                _resize(db, sip, details, is_remembered=True)
            else:
                _apply(db, sip, details, is_remembered=True)
                replanned.append(sip)
    db.flush()
    # Last, because fetching a price can save what was done so far
    for sip in replanned:
        _post_due(db, sip)
    del in_reach


def skip_next(db: Session, user_id: int, sip_id: int, on: date) -> None:
    """Leaves out the next purchase, if it is still the one on this day. The caller commits."""
    sip = _find(db, user_id, sip_id)
    item, _ = _next_purchase(db, sip) if sip.status == "ACTIVE" else (None, [])
    if item is None or item.purchase_date != on:
        raise Conflict(f"Its next purchase is no longer on {on:%d %b %Y}. Look at it again first.")
    item.status = "SKIPPED"


def _refuse_stopped(sip: SIPS) -> None:
    if sip.status == "STOPPED":
        raise Conflict("This SIP was stopped. Create a new one instead.")


def _apply(db: Session, sip: SIPS, details: SipChange, is_remembered: bool = False) -> None:
    """Everything but making the purchases that are due."""
    _refuse_stopped(sip)
    _resize(db, sip, details, is_remembered)
    is_new_time = _change_time(db, sip, details)
    is_new_load = _change_load(db, sip, details)
    if "account_id" in details.model_fields_set:
        _pay_from(db, sip, details.account_id)
    if details.schedule is not None:
        _reschedule(db, sip, details.schedule)
    if "end_date" in details.model_fields_set:
        if details.end_date is not None and details.end_date < today():
            _end_in_the_past(db, sip, details.end_date, details.remove_later)
        sip.end_date = details.end_date
        if details.end_date is not None:
            db.execute(
                delete(SipInstallments).where(
                    SipInstallments.sip_id == sip.id,
                    SipInstallments.status != "POSTED",
                    SipInstallments.purchase_date > details.end_date,
                )
            )
    if details.schedule is not None and sip.end_date is not None and sip.end_date < sip.start_date:
        raise InvalidRequest("The end date is before the next purchase. Pick a later one, or leave it empty.")
    if details.status is not None:
        _change_status(db, sip, details.status)
    if sip.status == "ACTIVE" or (details.schedule is not None and sip.status == "PAUSED"):
        _extend(db, sip)
    if is_new_time:
        _price_again(db, sip)
    elif is_new_load:
        _price_again(db, sip, until=entry_load.ENDED)


def _end_in_the_past(db: Session, sip: SIPS, end: date, remove_later: bool) -> None:
    """Purchases from after the end stay in the portfolio, unless they are to go."""
    first = db.scalar(select(func.min(SipInstallments.purchase_date)).where(SipInstallments.sip_id == sip.id))
    first = min(first or sip.start_date, sip.start_date)
    if end < first:
        raise InvalidRequest(
            f"The first purchase is on {first:%d %b %Y}. Pick an end date from then on, or delete the SIP."
        )
    if not remove_later:
        return
    asset = sip_assets.of_sip(db, sip)
    after = SipInstallments.sip_id == sip.id, SipInstallments.purchase_date > end
    bought = asset.bought(db.scalars(select(SipInstallments).where(*after)).all())
    db.execute(delete(SipInstallments).where(*after))
    asset.take_back([item.id for item in bought.values()])
    try:
        asset.settle(sip.user_id)
    except Conflict as exc:
        raise Conflict(f"{exc.message} Delete that sale first, or keep the purchases.", exc.in_the_way) from exc


def later(db: Session, user_id: int, sip_id: int, day: date) -> LaterOut:
    """The purchases that were made after a day."""
    sip = _find(db, user_id, sip_id)
    items = select(SipInstallments).where(SipInstallments.sip_id == sip.id, SipInstallments.purchase_date > day)
    bought = sip_assets.of_sip(db, sip).bought(db.scalars(items).all()).values()
    return LaterOut(count=len(bought), amount=sum((item.amount for item in bought), Decimal(0)))


def _reschedule(db: Session, sip: SIPS, schedule: NewSchedule) -> None:
    """Plan everything after today again. Earlier purchases, and later ones added by hand, stay."""
    if schedule.next_date <= today():
        raise InvalidRequest("Pick a day after today for the next purchase")
    mine = SipInstallments.sip_id == sip.id
    planned = SipInstallments.sequence >= 0
    db.execute(
        delete(SipInstallments).where(
            mine, planned, SipInstallments.status != "POSTED", SipInstallments.purchase_date > today()
        )
    )
    # The new schedule counts from zero again, so the old places move out of its way
    lowest = min(db.scalar(select(func.min(SipInstallments.sequence)).where(mine)) or 0, 0)
    db.execute(update(SipInstallments).where(mine, planned).values(sequence=lowest - 1 - SipInstallments.sequence))
    sip.start_date, sip.sip_day = schedule.next_date, schedule.next_date.day
    sip.interval_count, sip.interval_unit = schedule.interval_count, schedule.interval_unit
    sip.repeat_on = schedule.repeat_on
    sip.frequency = describe(schedule.interval_count, schedule.interval_unit, schedule.next_date, schedule.repeat_on)


def _change_time(db: Session, sip: SIPS, details: SipChange) -> bool:
    if details.price_at is None or (details.price_at, details.price_time) == (sip.price_at, sip.price_time):
        return False
    if sip.stock_id is None:
        raise InvalidRequest("A fund has one NAV a day, so there is no time to pick")
    sip.price_at, sip.price_time = details.price_at, details.price_time
    sip_assets.of_sip(db, sip).prices(until=today())  # refuses here if the prices can't be reached
    return True


def _change_load(db: Session, sip: SIPS, details: SipChange) -> bool:
    load = details.entry_load or None  # zero is none
    if "entry_load" not in details.model_fields_set or load == sip.entry_load:
        return False
    first = db.scalar(select(func.min(SipInstallments.purchase_date)).where(SipInstallments.sip_id == sip.id))
    if load and (sip.scheme_code is None or first is None or first >= entry_load.BEGUN_BEFORE):
        raise InvalidRequest("Only a fund's SIP that began before August 2009 paid an entry load")
    sip.entry_load = load
    return True


def _price_again(db: Session, sip: SIPS, until: date = date.max) -> None:
    """Past purchases before a day follow the new time or entry load. Prices that the user typed stay."""
    posted = db.scalars(
        select(SipInstallments).where(
            SipInstallments.sip_id == sip.id,
            SipInstallments.status == "POSTED",
            SipInstallments.custom_nav.is_(None),
            SipInstallments.purchase_date < until,
        )
    ).all()
    _repost(db, sip, posted, InstallmentValues(), is_asked=False)


def _resize(db: Session, sip: SIPS, details: SipChange, is_remembered: bool = False) -> None:
    if details.amount is None and details.quantity is None:
        return
    quantity = sip_assets.of_sip(db, sip).closest(details.quantity)
    if (details.amount, quantity) == (sip.amount, sip.quantity):
        return
    if not is_remembered:
        _remember_sizes(db, [sip.id])
    sip.amount, sip.quantity = details.amount, quantity


def _remember_sizes(db: Session, sip_ids: list[int]) -> None:
    """What was already bought keeps the size the SIP had, in case it is corrected later."""
    if not sip_ids:
        return
    posted = (
        update(SipInstallments)
        .where(
            SipInstallments.sip_id == SIPS.id,
            SIPS.id.in_(sip_ids),
            SipInstallments.status == "POSTED",
            SipInstallments.amount.is_(None),
        )
        .execution_options(synchronize_session=False)
    )
    db.execute(posted.where(SIPS.quantity.is_(None)).values(amount=SIPS.amount))
    db.execute(
        posted.where(SIPS.quantity.is_not(None), SipInstallments.custom_units.is_(None)).values(
            custom_units=SIPS.quantity
        )
    )


def _pay_from(db: Session, sip: SIPS, account_id: int | None) -> None:
    """From now on, or no account any more. Past purchases without one get this one, and the others keep theirs."""
    account_service.check_link(db, sip.user_id, account_id, sip.account_id)
    sip.account_id = account_id
    sip_assets.of_sip(db, sip).pay_from(sip.id, account_id)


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
            _refuse_dates_before_first_price(sip_assets.of_sip(db, sip), [details.date])
        _refuse_taken(db, sip_id, details.date)
        _refuse_if_stopped(sip, item, details)
        if sip.status != "STOPPED":
            _refuse_after_end(sip.end_date, details.date)
        item.purchase_date = details.date
    _repost(db, sip, [item], details)
    return _saved(db, sip)


def add_installment(db: Session, user_id: int, sip_id: int, details: AddedDate) -> SipOut:
    """Put a purchase between the others. They all stay as they are."""
    lock_user(db, user_id)
    sip = _find(db, user_id, sip_id)
    if sip.status == "STOPPED" and details.date > today():
        raise Conflict("This SIP was stopped, so it can't buy anything later")
    if sip.status != "STOPPED":
        _refuse_after_end(sip.end_date, details.date)
    asset = sip_assets.of_sip(db, sip)
    units = asset.closest(details.units)
    asset.check_invested(details.invested)
    if details.nav is None:
        _refuse_dates_before_first_price(asset, [details.date])
    _refuse_taken(db, sip_id, details.date)
    lowest = db.scalar(select(func.min(SipInstallments.sequence)).where(SipInstallments.sip_id == sip_id))
    item = SipInstallments(
        sip_id=sip_id,
        sequence=min(lowest or 0, 0) - 1,
        purchase_date=details.date,
        amount=details.amount if details.amount != sip.amount else None,
        custom_invested=details.invested,
        custom_nav=details.nav,
        custom_units=units if units != sip.quantity or details.amount else None,
        status="SCHEDULED",
    )
    db.add(item)
    db.flush()
    if details.date <= today():
        _post(db, sip, [item], is_asked=True)
    return _saved(db, sip)


def _refuse_taken(db: Session, sip_id: int, day: date) -> None:
    clash = select(SipInstallments.id).where(SipInstallments.sip_id == sip_id, SipInstallments.purchase_date == day)
    if db.scalar(clash) is not None:
        raise Conflict(f"This SIP already has a purchase on {day:%d %b %Y}")


def change_installments(db: Session, user_id: int, sip_id: int, details: InstallmentsChange) -> SipOut:
    """The same new amount, price or status for many purchases. Either all of them change or none."""
    lock_user(db, user_id)
    sip = _find(db, user_id, sip_id)
    _repost(db, sip, _installments(db, sip, details.ids), details)
    return _saved(db, sip)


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
    if sip.status == "STOPPED" and item.bought_id is None and details.skipped is not True:
        raise Conflict("This SIP was stopped, so its open dates can't be changed")


def _repost(
    db: Session,
    sip: SIPS,
    items: Sequence[SipInstallments],
    details: InstallmentValues,
    is_asked: bool = True,
) -> None:
    """Change the purchases. Posted ones are taken back and posted again. The caller commits."""
    given = details.model_fields_set
    asset = sip_assets.of_sip(db, sip)
    units = asset.closest(details.units)
    asset.check_invested(details.invested)
    bought = asset.bought(items)
    for item in items:
        _refuse_if_stopped(sip, item, details)
        if details.amount is not None:
            item.amount = details.amount
        elif item.amount is None and sip.quantity is None and item.id in bought:
            item.amount = bought[item.id].amount
        if "invested" in given:
            item.custom_invested = details.invested
            if details.invested is not None and sip.quantity is None:
                item.amount = item.amount or sip.amount  # it belongs to this amount, also if the SIP's changes
        elif details.amount is not None:
            item.custom_invested = None  # it no longer fits
        if "nav" in given:
            item.custom_nav = details.nav
        if "units" in given:
            item.custom_units = units
            if sip.quantity is not None and details.amount is None:
                item.amount = None  # the units decide what it costs
        elif details.amount is not None or "invested" in given or ("nav" in given and not _is_estimate(sip, item)):
            item.custom_units = None  # they no longer fit
        if item.bought_id is not None:
            item.transaction_id = item.stock_transaction_id = None
            item.status = "SCHEDULED"
        if details.skipped is not None:
            item.status = "SKIPPED" if details.skipped else "SCHEDULED"
            item.is_failed = details.failed
    db.flush()
    asset.take_back([item.id for item in bought.values()])
    due = [item for item in items if item.status == "SCHEDULED" and item.purchase_date <= today()]
    posted = _post(db, sip, due, {key: item.account_id for key, item in bought.items()}, is_asked=is_asked)
    if bought and not posted:  # otherwise that is done
        asset.settle(sip.user_id)


def remove(db: Session, user_id: int, sip_id: int, with_transactions: bool) -> None:
    """Delete the plan. Its purchases stay in the portfolio unless asked otherwise."""
    lock_user(db, user_id)
    sip = _find(db, user_id, sip_id)
    asset = sip_assets.of_sip(db, sip)
    db.execute(delete(SipInstallments).where(SipInstallments.sip_id == sip_id))
    asset.forget_sip(sip_id, with_transactions)
    db.delete(sip)
    try:
        asset.settle(user_id)
    except Conflict as exc:
        raise Conflict(f"{exc.message} Delete that sale first, or keep the purchases.", exc.in_the_way) from exc
    db.commit()

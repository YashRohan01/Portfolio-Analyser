"""Adding, changing and listing deposits, accounts, bonds, metals and the other types in investment_types."""

from collections import defaultdict
from dataclasses import replace
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation

from dateutil.relativedelta import relativedelta
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.calculations.bank_deposits import Stated
from app.calculations.ledger import NotEnoughUnits
from app.calculations.returns import xirr
from app.calculations.schedule import occurrence
from app.core.errors import Conflict, InvalidRequest, NotFound
from app.models import InvestmentEntries, Investments, RecurringPayments
from app.schemas.ids import RowId
from app.schemas.in_the_way import InTheWay
from app.schemas.investments import (
    ClosingIn,
    EntryIn,
    EntryOut,
    EstimateOut,
    FieldOut,
    InterestPage,
    InterestStep,
    InvestmentChange,
    InvestmentOut,
    InvestmentTotals,
    KindOut,
    OptionOut,
    PayoutOut,
    RatePoint,
    TypeOut,
)
from app.schemas.pages import PageRequest, cut
from app.schemas.portfolio import UpcomingOut
from app.schemas.recurring import LinkOut
from app.services import account_service, world_price_service
from app.services.contracts import AccountMovement, CashFlow, DuePayment, Position, Snapshot
from app.services.investment_types import (
    ACCOUNT,
    ENTRY_KINDS,
    KVP_MONTHS,
    RECURRING,
    TYPES,
    UNITS,
    VALUE,
    Field,
    InvestmentType,
)
from app.services.investment_valuation import Valuation, deposit_of, value_of
from app.services.kept_reads import kept_assets
from app.services.lots import open_lots, sales
from app.services.transaction_service import lock_user
from app.utils.dates import today

ASSET_TYPE = "INVESTMENT"
ZERO = Decimal(0)
SOON = timedelta(days=60)
BALANCE_SO_FAR = "Balance so far"
SAVINGS = "SAVINGS_ACCOUNT"

COLUMNS = (
    "name",
    "institution",
    "start_date",
    "maturity_date",
    "amount",
    "rate",
    "compounding",
    "payout",
    "face_value",
)
# Answers that become the first entries, so they are asked only once
OPENING = {
    "bought_on",
    "quantity",
    "price",
    "charges",
    "balance",
    "balance_on",
    "monthly_amount",
    "monthly_from",
    "employer_monthly",
    "invested_on",
    "first_amount",
    "current_value",
}


# ---------- The catalogue ----------


def types() -> list[TypeOut]:
    return [
        TypeOut(
            key=item.key,
            name=item.name,
            short=item.short,
            group=item.group,
            method=item.method,
            about=item.about,
            unit=item.unit,
            entry_kinds=list(ENTRY_KINDS[item.method]),
            labels=list(item.labels),
            fields=[
                FieldOut(
                    name=question.name,
                    label=question.label,
                    kind=question.kind,
                    required=question.required,
                    hint=question.hint,
                    example=question.example,
                    options=[OptionOut(value=value, label=label) for value, label in question.options],
                    default=question.default,
                    opening=question.name in OPENING,
                )
                for question in item.fields
            ],
            rates=[RatePoint(since=since, rate=rate) for since, rate in item.rates],
            retired=item.retired,
        )
        for item in TYPES.values()
    ]


# ---------- Reading the form ----------

PLACES = {"money": 2, "price": 6, "quantity": 6, "percent": 4}


def _read(question: Field, text: str | None):
    """One answer as a date, number or text."""
    text = (text or "").strip()
    if not text:
        if question.required:
            raise InvalidRequest(f"Fill in: {question.label}")
        return None
    if question.kind in ("date", "past_date"):
        return _read_date(question, text)
    if question.kind in PLACES:
        return _read_number(question, text)
    if question.kind == "choice" and text not in dict(question.options):
        raise InvalidRequest(f"Choose one of the options: {question.label}")
    if len(text) > 500:
        raise InvalidRequest(f"This is too long: {question.label}")
    return text


def _read_date(question: Field, text: str) -> date:
    try:
        day = date.fromisoformat(text)
    except ValueError:
        raise InvalidRequest(f"This is not a date: {question.label}") from None
    if question.kind == "past_date" and day > today():
        raise InvalidRequest(f"This can't be in the future: {question.label}")
    if not 1950 <= day.year <= 2150:
        raise InvalidRequest(f"Check the year: {question.label}")
    return day


def _read_number(question: Field, text: str) -> Decimal:
    try:
        number = Decimal(text)
    except InvalidOperation:
        number = Decimal("NaN")
    if not number.is_finite():
        raise InvalidRequest(f"This is not a number: {question.label}")
    if question.kind == "percent":
        if not 0 <= number <= 100:
            raise InvalidRequest(f"This must be between 0 and 100: {question.label}")
    elif number < 0 or (number == 0 and question.required):
        raise InvalidRequest(f"This must be more than 0: {question.label}")
    elif number >= Decimal("1e12"):
        raise InvalidRequest(f"This is too large: {question.label}")
    return round(number, PLACES[question.kind])


def _answers(kind: InvestmentType, values: dict[str, str | None], opening: bool) -> dict:
    questions = [item for item in kind.fields if opening or item.name not in OPENING]
    unknown = set(values) - {item.name for item in kind.fields}
    if unknown:
        raise InvalidRequest(f"{kind.name} has no {', '.join(sorted(unknown))}")
    return {item.name: _read(item, values.get(item.name)) for item in questions}


def _fill(investment: Investments, kind: InvestmentType, answers: dict) -> None:
    for name in COLUMNS:
        value = answers.get(name)
        setattr(investment, name, int(value) if name in ("compounding", "payout") and value is not None else value)
    investment.details = {
        name: str(value)
        for name, value in answers.items()
        if name not in COLUMNS and name not in OPENING and value is not None
    }
    if not investment.name:
        investment.name = f"{kind.name}, {investment.institution}" if investment.institution else kind.name
    if investment.maturity_date is None and kind.tenure_months:
        investment.maturity_date = _maturity(investment, kind)
    if investment.start_date and investment.maturity_date and investment.maturity_date <= investment.start_date:
        raise InvalidRequest("The maturity date must be after the start")
    if kind.by_days:
        _fill_receipt(investment)


def _fill_receipt(investment: Investments) -> None:
    """The user's own figures for a deposit. They have to fit its dates, and mean nothing if interest is paid out."""
    details = investment.details
    if investment.payout:
        details.pop("maturity_amount", None)
        details.pop("current_amount", None)
    if "current_amount" not in details:
        details.pop("current_on", None)
        return
    on = date.fromisoformat(details.setdefault("current_on", str(today())))
    if not investment.start_date < on < investment.maturity_date:
        raise InvalidRequest("The date of the amount so far must be between the start and the maturity")


def _maturity(investment: Investments, kind: InvestmentType) -> date:
    start, months = investment.start_date, kind.tenure_months
    if kind.key == "KVP":
        months = KVP_MONTHS.get(investment.rate.normalize(), months)
    if kind.tenure_from_march:
        start = date(start.year + (start.month > 3), 4, 1)
    return start + relativedelta(months=months)


def _opening_entries(kind: InvestmentType, answers: dict) -> list[InvestmentEntries]:
    if kind.method == UNITS:
        return [
            InvestmentEntries(
                kind="BUY",
                entry_date=answers["bought_on"],
                quantity=answers["quantity"],
                price=answers["price"],
                charges=answers.get("charges") or ZERO,
            )
        ]
    if kind.method not in (ACCOUNT, VALUE):
        return []
    entries, since = [], answers.get("start_date")
    if kind.method == VALUE:
        since = answers["invested_on"]
        entries.append(InvestmentEntries(kind="DEPOSIT", entry_date=since, amount=answers["first_amount"]))
        if answers["current_value"]:
            entries.append(InvestmentEntries(kind="VALUE", entry_date=today(), amount=answers["current_value"]))
        since = occurrence(since, 1, "MONTH", 1)
    elif answers["balance"]:
        since = answers["balance_on"]
        if since is None:
            raise InvalidRequest("Enter the date of the balance")
        entries.append(
            InvestmentEntries(kind="DEPOSIT", entry_date=since, amount=answers["balance"], label=BALANCE_SO_FAR)
        )
        since = occurrence(since, 1, "MONTH", 1)
    shares = [(answers.get("monthly_amount"), kind.labels[0] if kind.labels else None)]
    if kind.labels:
        shares.append((answers.get("employer_monthly"), kind.labels[1]))
    for amount, label in shares:
        if amount:
            first = answers.get("monthly_from") or since
            entries.append(
                InvestmentEntries(kind="DEPOSIT", entry_date=first, amount=amount, label=label, monthly=True)
            )
    return entries


# ---------- Changes ----------


def _get(db: Session, user_id: int, investment_id: int) -> Investments:
    investment = db.get(Investments, investment_id)
    if investment is None or investment.user_id != user_id:
        raise NotFound("Investment not found")
    return investment


def _entries(db: Session, investment_id: int) -> list[InvestmentEntries]:
    return list(db.scalars(select(InvestmentEntries).where(InvestmentEntries.investment_id == investment_id)))


def _check(db: Session, investment: Investments) -> None:
    """Refuse a change that takes out more than there was, or that falls outside the investment's life."""
    db.flush()
    entries = _entries(db, investment.id)
    first = investment.start_date
    for entry in entries:
        # A monthly entry may begin after today when it was filled in from the opening date
        if first and entry.entry_date < first:
            raise InvalidRequest(f"The entry on {entry.entry_date:%d %b %Y} is before the opening date")
        if investment.closed_on and entry.entry_date > investment.closed_on:
            raise Conflict(f"The entry on {entry.entry_date:%d %b %Y} is after it was closed")
    if investment.closed_on and first and investment.closed_on < first:
        raise InvalidRequest("It can't be closed before it was opened")
    try:
        value_of(investment, entries, {})
    except NotEnoughUnits as exc:
        unit = "₹" if TYPES[investment.type].method != UNITS else ""
        held, wanted = (f"{unit}{number.quantize(Decimal('0.01')):,}" for number in (exc.held, exc.wanted))
        raise Conflict(
            f"On {exc.on:%d %b %Y} this takes out {wanted}, but only {held} is there by then.",
            InTheWay(id=RowId.of(InvestmentEntries.__tablename__, exc.trade_id), kind="other_assets", on=exc.on),
        ) from exc


def check(db: Session, user_id: int, investment_id: int) -> None:
    """The same for an investment that was changed from outside, such as by undoing something."""
    _check(db, _get(db, user_id, investment_id))


def add(db: Session, user_id: int, key: str, values: dict[str, str | None], account_id: int | None = None) -> int:
    kind = TYPES.get(key)
    if kind is None:
        raise NotFound("Unknown type of investment")
    if kind.retired:
        raise InvalidRequest("Add your savings account under Accounts")
    account_service.check_link(db, user_id, account_id)
    answers = _answers(kind, values, opening=True)
    investment = Investments(user_id=user_id, type=key, account_id=account_id)
    _fill(investment, kind, answers)
    entries = _opening_entries(kind, answers)
    if kind.world:
        world_price_service.ensure(db, kind.world)
    lock_user(db, user_id)
    db.add(investment)
    db.flush()
    for entry in entries:
        entry.investment_id = investment.id
        db.add(entry)
    _check(db, investment)
    db.commit()
    return investment.id


PERIODS = {12: "month", 4: "quarter", 2: "half year", 1: "year"}
OFF_BY = Decimal("0.05")  # of the interest
OFF_AT_LEAST = 100  # rupees


def _is_far_off(stated: Decimal | None, calculated: Decimal, paid_in: Decimal) -> bool:
    allowed = max(abs(calculated - paid_in) * OFF_BY, OFF_AT_LEAST)
    return stated is not None and abs(stated - calculated) > allowed


def _rule(investment: Investments, kind: InvestmentType) -> str:
    """How the interest is worked out, in words."""
    if investment.payout:
        return "Interest is for the actual days, with 366 in a leap year, rounded to the nearest rupee each time."
    times = kind.compounding if investment.compounding is None else investment.compounding
    if not times:
        return "Simple interest for the actual days, with 366 in a leap year, rounded to the nearest rupee."
    period = PERIODS[times]
    return (
        f"Interest is added every {period} for its actual days, with 366 in a leap year, and rounded to the nearest "
        f"rupee. The days after the last full {period} earn simple interest."
    )


def estimate(key: str, values: dict[str, str | None]) -> EstimateOut:
    """Work out a deposit from the answers so far, without saving anything."""
    kind = TYPES.get(key)
    if kind is None or not kind.by_days:
        raise InvalidRequest("Only bank and company deposits can be worked out this way")
    investment = Investments(type=key)
    _fill(investment, kind, _answers(kind, values, opening=True))
    deposit = deposit_of(investment, kind)
    stated, maturity = deposit.stated, investment.maturity_date
    on = stated.current[0] if stated.current else min(today(), maturity)
    by_rules = replace(deposit, stated=Stated())
    current, final = by_rules.worth(on), by_rules.maturity_value
    paid = {day: sum((amount for when, amount in deposit.cash_in if when <= day), ZERO) for day in (on, maturity)}
    return EstimateOut(
        on=on,
        current_amount=replace(deposit, stated=Stated(maturity=stated.maturity)).worth(on),
        maturity_amount=replace(deposit, stated=Stated(current=stated.current)).maturity_value,
        calculated_current=current,
        calculated_maturity=final,
        current_differs=_is_far_off(stated.current and stated.current[1], current, paid[on]),
        maturity_differs=_is_far_off(stated.maturity, final, paid[maturity]),
        rules=_rule(investment, kind),
    )


def interest_steps(db: Session, user_id: int, investment_id: int, paging: PageRequest) -> InterestPage:
    """How the interest of a bank deposit adds up, quarter by quarter."""
    investment = _get(db, user_id, investment_id)
    kind = TYPES[investment.type]
    if not kind.by_days:
        return InterestPage(total=0, items=[], rules="")
    steps = [
        InterestStep(days=(step.end - step.begin).days, **vars(step)) for step in deposit_of(investment, kind).steps
    ]
    page = cut(steps, paging)
    return InterestPage(total=page.total, items=page.items, rules=_rule(investment, kind))


def change(db: Session, user_id: int, investment_id: int, details: InvestmentChange) -> None:
    lock_user(db, user_id)
    investment = _get(db, user_id, investment_id)
    kind = TYPES[investment.type]
    if "account_id" in details.model_fields_set:
        account_service.check_link(db, user_id, details.account_id, investment.account_id)
        investment.account_id = details.account_id
    _fill(investment, kind, _answers(kind, details.values, opening=False))
    _check(db, investment)
    db.commit()


def delete(db: Session, user_id: int, investment_id: int) -> None:
    db.delete(_get(db, user_id, investment_id))
    db.commit()


def close(db: Session, user_id: int, investment_id: int, details: ClosingIn) -> None:
    """Matured, withdrawn or sold: record what came back."""
    lock_user(db, user_id)
    investment = _get(db, user_id, investment_id)
    if TYPES[investment.type].method == UNITS:
        raise InvalidRequest("Record a sale instead")
    if investment.moved_to_id is not None:
        raise Conflict("This was moved to Accounts")
    account_service.check_link(db, user_id, details.account_id, investment.closed_account_id)
    investment.closed_on, investment.closed_amount = details.closed_on, details.amount
    investment.closed_account_id = details.account_id
    _check(db, investment)
    db.commit()


def reopen(db: Session, user_id: int, investment_id: int) -> None:
    investment = _get(db, user_id, investment_id)
    if investment.moved_to_id is not None:
        raise Conflict("This was moved to Accounts, so it can't be opened again here")
    investment.closed_on = investment.closed_amount = investment.closed_account_id = None
    db.commit()


def move_to_accounts(db: Session, user_id: int, investment_id: int) -> int:
    """Turn a savings account into one of the accounts, starting today with what is in it.

    The old record stays, closed, so the past of the portfolio doesn't change and nothing is counted twice.
    """
    lock_user(db, user_id)
    investment = _get(db, user_id, investment_id)
    if investment.type != SAVINGS or investment.closed_on is not None:
        raise InvalidRequest("Only an open savings account can be moved to Accounts")
    value = value_of(investment, _entries(db, investment.id), {}).value.quantize(Decimal("0.01"))
    account_id = account_service.add_moved(db, user_id, investment.name, investment.institution, value)
    investment.closed_on, investment.closed_amount, investment.moved_to_id = today(), value, account_id
    _check(db, investment)
    db.commit()
    return account_id


def _fill_entry(db: Session, entry: InvestmentEntries, investment: Investments, details: EntryIn) -> None:
    kind = TYPES[investment.type]
    if details.kind not in ENTRY_KINDS[kind.method]:
        raise InvalidRequest(f"{kind.name} can't have this kind of entry")
    if details.kind == "VALUE" and (details.price is None) == (kind.method == UNITS):
        raise InvalidRequest("Enter the price per unit" if kind.method == UNITS else "Enter the total value")
    if details.label and details.label not in kind.labels:
        raise InvalidRequest("Unknown kind of contribution")
    account_service.check_link(db, investment.user_id, details.account_id, entry.account_id)
    if details.monthly and not entry.monthly and _has_recurring(db, investment.id):
        raise Conflict(f"A recurring payment already goes into {investment.name}. Change that one instead.")
    for name, value in details.model_dump().items():
        setattr(entry, name, value)


def _has_recurring(db: Session, investment_id: int) -> bool:
    return db.scalar(select(RecurringPayments.id).where(RecurringPayments.investment_id == investment_id)) is not None


def _pays_itself(entry: InvestmentEntries, investment: Investments) -> bool:
    """A deposit of the user's own money that repeats every month and hasn't ended."""
    return (
        entry.kind == "DEPOSIT"
        and entry.monthly
        and (entry.until is None or entry.until > today())
        and not _is_from_outside(entry, TYPES[investment.type])
    )


def _takes_deposits(investment: Investments) -> bool:
    kind = TYPES[investment.type]
    return "DEPOSIT" in ENTRY_KINDS[kind.method] and not kind.retired


def check_takes_recurring(db: Session, user_id: int, investment_id: int) -> None:
    """Refuse an investment that can't get deposits, or that already gets the same one every month by itself."""
    investment = _get(db, user_id, investment_id)
    if not _takes_deposits(investment):
        raise InvalidRequest(f"{investment.name} doesn't take regular deposits")
    if investment.closed_on:
        raise Conflict(f"{investment.name} is closed")
    check_not_paid_twice(db, user_id, investment_id)


def check_not_paid_twice(db: Session, user_id: int, investment_id: int) -> None:
    investment = _get(db, user_id, investment_id)
    if any(_pays_itself(entry, investment) for entry in _entries(db, investment_id)):
        raise Conflict(f"{investment.name} already has a deposit that repeats every month. End that one first.")


def deposit(
    db: Session, user_id: int, investment_id: int, days: list[date], amount: Decimal, account_id: int, recurring_id: int
) -> None:
    """Recurring payments go into the investment, one on each day. The caller has locked the user, and commits."""
    investment = _get(db, user_id, investment_id)
    labels = TYPES[investment.type].labels
    db.add_all(
        InvestmentEntries(
            investment_id=investment.id,
            kind="DEPOSIT",
            entry_date=on,
            amount=amount,
            label=labels[0] if labels else None,
            account_id=account_id,
            recurring_id=recurring_id,
        )
        for on in days
    )
    _check(db, investment)


def add_entry(db: Session, user_id: int, investment_id: int, details: EntryIn) -> None:
    lock_user(db, user_id)
    investment = _get(db, user_id, investment_id)
    entry = InvestmentEntries(investment_id=investment.id)
    _fill_entry(db, entry, investment, details)
    db.add(entry)
    _check(db, investment)
    db.commit()


def _get_entry(db: Session, investment: Investments, entry_id: int) -> InvestmentEntries:
    entry = db.get(InvestmentEntries, entry_id)
    if entry is None or entry.investment_id != investment.id:
        raise NotFound("Entry not found")
    return entry


def change_entry(db: Session, user_id: int, investment_id: int, entry_id: int, details: EntryIn) -> None:
    lock_user(db, user_id)
    investment = _get(db, user_id, investment_id)
    _fill_entry(db, _get_entry(db, investment, entry_id), investment, details)
    _check(db, investment)
    db.commit()


def delete_entry(db: Session, user_id: int, investment_id: int, entry_id: int) -> None:
    lock_user(db, user_id)
    investment = _get(db, user_id, investment_id)
    db.delete(_get_entry(db, investment, entry_id))
    _check(db, investment)
    db.commit()


# ---------- Reading ----------


def kinds(db: Session, user_id: int) -> list[KindOut]:
    """The types the user has something of, in the order of the catalogue. What became an account is left out."""
    counts = dict(
        db.execute(
            select(Investments.type, func.count())
            .where(Investments.user_id == user_id, Investments.moved_to_id.is_(None))
            .group_by(Investments.type)
        ).all()
    )
    return [KindOut(key=key, name=kind.short, count=counts[key]) for key, kind in TYPES.items() if key in counts]


@kept_assets
def all_of(db: Session, user_id: int) -> list[tuple[Investments, Valuation, list[InvestmentEntries]]]:
    investments = list(
        db.scalars(select(Investments).where(Investments.user_id == user_id).order_by(Investments.name, Investments.id))
    )
    entries = defaultdict(list)
    ids = [item.id for item in investments]
    for entry in db.scalars(select(InvestmentEntries).where(InvestmentEntries.investment_id.in_(ids))):
        entries[entry.investment_id].append(entry)
    world = _world(db, investments)
    return [(item, value_of(item, entries[item.id], world), entries[item.id]) for item in investments]


def _world(db: Session, investments: list[Investments]):
    return world_price_service.load(db, {world for item in investments if (world := TYPES[item.type].world)})


def positions(db: Session, user_id: int) -> list[Position]:
    # An account without any money in it yet has nothing to add to the portfolio
    return [position_of(investment, valued) for investment, valued, _ in all_of(db, user_id) if valued.flows]


def position_of(investment: Investments, valued: Valuation) -> Position:
    kind = TYPES[investment.type]
    return Position(
        asset_type=ASSET_TYPE,
        ref=investment.public_id,
        name=investment.name,
        invested=valued.invested,
        value=valued.value,
        realised=valued.realised,
        income=valued.income,
        units=valued.ledger.units if valued.ledger else None,
        price=valued.price,
        price_date=valued.price_date,
        flows=valued.flows,
        snapshot_on=lambda day: Snapshot(*valued.snapshot_on(day)),
        groups={
            "asset_type": kind.group,
            "category": kind.name,
            "issuer": investment.institution or kind.name,
            "type": kind.key,
        },
        parted=valued.parted
        and (
            lambda level_of: {level: position_of(investment, some) for level, some in valued.parted(level_of).items()}
        ),
    )


def _values(investment: Investments, kind: InvestmentType) -> dict[str, str | None]:
    result = {}
    for question in kind.fields:
        if question.name in OPENING:
            continue
        value = (
            getattr(investment, question.name) if question.name in COLUMNS else investment.details.get(question.name)
        )
        if isinstance(value, Decimal):
            value = format(value.normalize(), "f")
        result[question.name] = None if value is None else str(value)
    return result


def detail(db: Session, user_id: int, investment_id: int) -> InvestmentOut:
    investment = _get(db, user_id, investment_id)
    entries = _entries(db, investment.id)
    valued = value_of(investment, entries, _world(db, [investment]))
    ledger = valued.ledger
    return InvestmentOut(
        **totals(investment, valued, entries).__dict__,
        payouts=[PayoutOut(on=item.on, amount=item.amount) for item in reversed(valued.payouts)],
        credited=[PayoutOut(on=on, amount=amount) for on, amount in reversed(valued.credited)],
        entries=[
            EntryOut.model_validate(item)
            for item in sorted(entries, key=lambda item: (item.entry_date, item.id), reverse=True)
        ],
        open_lots=open_lots(ledger, valued.price, InvestmentEntries.__tablename__) if ledger else [],
        sales=sales(ledger, InvestmentEntries.__tablename__) if ledger else [],
    )


def totals(investment: Investments, valued: Valuation, entries: list[InvestmentEntries]) -> InvestmentTotals:
    """Everything about one investment except the rows behind it."""
    kind, ledger = TYPES[investment.type], valued.ledger
    gain = valued.value - valued.invested + valued.realised + valued.income
    put_in = sum((flow.amount for flow in valued.flows if flow.amount > 0), ZERO)
    known = max((item.entry_date for item in entries if item.price is not None), default=None)
    return InvestmentTotals(
        id=investment.id,
        type=kind.key,
        type_name=kind.name,
        group=kind.group,
        method=kind.method,
        unit=kind.unit,
        name=investment.name,
        institution=investment.institution,
        start_date=investment.start_date,
        maturity_date=investment.maturity_date,
        closed_on=investment.closed_on,
        closed_amount=investment.closed_amount,
        account_id=investment.account_id,
        closed_account_id=investment.closed_account_id,
        moved_to_id=investment.moved_to_id,
        values=_values(investment, kind),
        invested=valued.invested,
        value=valued.value,
        unrealised_gain=valued.value - valued.invested,
        realised_gain=valued.realised,
        income=valued.income,
        total_gain=gain,
        gain_ratio=gain / put_in if put_in else None,
        yearly_return=xirr([*((flow.on, -flow.amount) for flow in valued.flows), (today(), valued.value)]),
        rate=valued.rate,
        maturity_value=valued.maturity_value,
        units=ledger.units if ledger else None,
        average_cost=ledger.average_cost if ledger else None,
        price=valued.price,
        price_date=valued.price_date,
        price_is_estimate=bool(ledger and valued.price_date and valued.price_date != known),
    )


def upcoming(db: Session, user_id: int) -> list[UpcomingOut]:
    """Maturities, instalments and interest in the next 60 days, and what has matured but is still open."""
    result = []
    for investment, valued, _ in all_of(db, user_id):
        if investment.closed_on or not valued.value:
            continue
        found = [
            ("MATURITY", investment.maturity_date, valued.maturity_value),
            ("INSTALMENT", valued.next_instalment, investment.amount),
        ]
        if valued.next_payout:
            found.append(("INTEREST", valued.next_payout.on, valued.next_payout.amount))
        result += [
            UpcomingOut(
                what=what,
                ref=investment.public_id,
                name=investment.name,
                detail=TYPES[investment.type].name,
                on=on,
                amount=amount,
            )
            for what, on, amount in found
            if on and on <= today() + SOON
        ]
    return result


def _is_from_outside(entry: InvestmentEntries, kind: InvestmentType) -> bool:
    """Money that never was in one of the user's accounts: an old balance, or the employer's share."""
    return entry.label == BALANCE_SO_FAR or entry.label in kind.labels[1:]


def account_of(flow: CashFlow, entry: InvestmentEntries | None, investment: Investments) -> int | None:
    """The account the money came from or went to. None when it never was in one."""
    if flow.is_closing:
        return None if investment.moved_to_id else investment.closed_account_id or investment.account_id
    if entry is None:
        return investment.account_id
    return None if _is_from_outside(entry, TYPES[investment.type]) else entry.account_id or investment.account_id


def _repeats(flow: CashFlow, entry: InvestmentEntries | None, kind: InvestmentType) -> bool:
    if flow.amount <= 0 or flow.is_closing:
        return False
    return kind.method == RECURRING if entry is None else entry.monthly or entry.recurring_id is not None


@kept_assets
def movements(db: Session, user_id: int) -> list[AccountMovement]:
    """What was paid in from the user's accounts, and the interest, sales and maturities that came back."""
    result = []
    for investment, valued, known in all_of(db, user_id):
        kind, entries = TYPES[investment.type], {item.id: item for item in known}
        for flow in valued.flows:
            entry = entries.get(flow.entry_id)
            account_id = account_of(flow, entry, investment)
            if account_id is None or not flow.amount:
                continue
            label = f"{'Into' if flow.amount > 0 else 'From'} {investment.name}"
            ref = investment.public_id
            result.append(
                AccountMovement(
                    account_id,
                    flow.on,
                    -flow.amount,
                    label,
                    ASSET_TYPE,
                    ref,
                    flow.entry_id or 0,
                    is_recurring=_repeats(flow, entry, kind),
                )
            )
    return result


def _next_monthly(entry: InvestmentEntries) -> date | None:
    """After today, because today's is counted already."""
    index = 0
    while (day := occurrence(entry.entry_date, 1, "MONTH", index)) <= today():
        index += 1
    return None if entry.until and day > entry.until else day


def instalments_until(db: Session, user_id: int, until: date) -> list[DuePayment]:
    """The next instalment of each recurring deposit, and of each deposit that repeats every month."""
    result = []
    for item, valued, entries in all_of(db, user_id):
        if valued.next_instalment:
            result.append(
                DuePayment(
                    item.public_id,
                    item.name,
                    valued.next_instalment,
                    item.amount,
                    item.account_id,
                    issuer=item.institution,
                )
            )
        for entry in entries:
            account_id = entry.account_id or item.account_id
            # Without an account it is taken from a salary, and never was the user's to plan
            if item.closed_on is None and account_id and _pays_itself(entry, item) and (day := _next_monthly(entry)):
                result.append(
                    DuePayment(item.public_id, item.name, day, entry.amount, account_id, issuer=item.institution)
                )
    return [due for due in result if today() <= due.on <= until]


def recurring_links(db: Session, user_id: int) -> list[LinkOut]:
    """Recurring deposits, whose account can be chosen, and what a recurring payment can go into."""
    result = []
    for item, valued, entries in all_of(db, user_id):
        kind = TYPES[item.type]
        if valued.next_instalment:
            result.append(
                LinkOut(
                    kind="INSTALMENT",
                    ref=item.public_id,
                    name=item.name,
                    detail=kind.name,
                    amount=item.amount,
                    frequency="Every month",
                    next_date=valued.next_instalment,
                    account_id=item.account_id,
                )
            )
        elif _takes_deposits(item) and not item.closed_on and not any(_pays_itself(entry, item) for entry in entries):
            result.append(
                LinkOut(
                    kind="INVESTMENT",
                    ref=item.public_id,
                    name=item.name,
                    detail=kind.name,
                    account_id=item.account_id,
                )
            )
    return result


def savings_to_move(db: Session, user_id: int) -> list[Investments]:
    return list(
        db.scalars(
            select(Investments).where(
                Investments.user_id == user_id, Investments.type == SAVINGS, Investments.closed_on.is_(None)
            )
        )
    )

"""Changes SIPs, recurring payments and EMIs, one or many at once, and says beforehand what each becomes.

This is the one place for it, whoever asks: the chat works out the new terms here, the user checks them next to the old
ones, and only what was confirmed comes back to be saved.
"""

from dataclasses import dataclass, replace
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Literal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.calculations.schedule import describe, is_last_of_its_weekday, occurrence
from app.models import Mutual_Funds
from app.schemas.ids import RowId
from app.schemas.payment_changes import ChangedKind, ChangedPayment, PaymentChange, Terms
from app.schemas.schedule import LATEST, IntervalUnit
from app.schemas.sips import NewSchedule, SipChange
from app.services import account_service, loan_service, recurring_service, sip_service, voice_request_service
from app.services.transaction_service import lock_user
from app.utils.dates import today
from app.utils.money import rupees

TABLES = {"SIP": "sips", "PAYMENT": "recurring_payments", "EMI": "loans"}
MOST = Decimal(10) ** 13
MONTHLY = "Every month"


@dataclass(frozen=True)
class Payment:
    """One payment as it is now."""

    kind: ChangedKind
    id: int
    name: str
    terms: Terms
    repeat_on: str = "SAME_DAY"
    sip_kind: Literal["FUND", "STOCK", "ETF"] | None = None
    issuer: str | None = None
    also: str = ""  # other words that it is known by


@dataclass
class Wanted:
    """What somebody asked for, before it is worked out for each payment."""

    way: Literal["MORE", "LESS", "TO"] | None = None
    amount: Decimal | None = None
    percent: Decimal | None = None
    times: Decimal | None = None
    units: Decimal | None = None
    every: int | None = None
    interval: IntervalUnit | None = None
    next_date: date | None = None
    end_date: date | None = None
    no_end: bool = False
    account_id: int | None = None
    status: Literal["ACTIVE", "PAUSED", "STOPPED"] | None = None
    skip: bool = False

    @property
    def has_size(self) -> bool:
        return any(item is not None for item in (self.amount, self.percent, self.times, self.units))

    @property
    def is_empty(self) -> bool:
        return self == Wanted(way=self.way)

    def then(self, later: "Wanted") -> "Wanted":
        """Both together, when somebody asked for two things. What was said last counts."""
        sizes = ("way", "amount", "percent", "times", "units")
        ends = ("end_date", "no_end")
        taken = {
            name: value
            for name, value in vars(later).items()
            if name not in (*sizes, *ends) and value not in (None, False)
        }
        if later.has_size:
            taken |= {name: getattr(later, name) for name in sizes}
        if later.end_date or later.no_end:
            taken |= {name: getattr(later, name) for name in ends}
        return replace(self, **taken)


class CantBe(Exception):
    """Why one payment can't become what was asked for."""


# ---------- As they are ----------


def current(db: Session, user_id: int) -> list[Payment]:
    """Everything that is paid again and again and can be changed here, also what is paused."""
    accounts = {item.id: item.name for item in account_service.all_of(db, user_id)}

    def terms(**given) -> Terms:
        account_id = given["account_id"]
        return Terms(**({"quantity": None} | given), account_name=accounts.get(account_id))

    sips = [item for item in sip_service.list_all(db, user_id) if item.status in ("ACTIVE", "PAUSED")]
    codes = {item.scheme_code for item in sips if item.scheme_code}
    asked = select(Mutual_Funds.scheme_code, Mutual_Funds.fund_house).where(Mutual_Funds.scheme_code.in_(codes))
    houses = dict(db.execute(asked).all()) if codes else {}
    result = [
        Payment(
            "SIP",
            int(sip.id),
            sip.name,
            terms(
                amount=sip.amount,
                quantity=sip.quantity,
                frequency=sip.frequency,
                interval_count=sip.interval_count,
                interval_unit=sip.interval_unit,
                next_date=sip.next_date,
                end_date=sip.end_date,
                account_id=sip.account_id,
                status=sip.status,
            ),
            repeat_on=sip.repeat_on,
            sip_kind=sip.kind,
            also=f"{houses.get(sip.scheme_code) or ''} {sip.symbol or ''}",
        )
        for sip in sips
    ]
    result += [
        Payment(
            "PAYMENT",
            plan.id,
            plan.name,
            terms(
                amount=plan.amount,
                frequency=describe(plan.interval_count, plan.interval_unit, plan.start_date, plan.repeat_on),
                interval_count=plan.interval_count,
                interval_unit=plan.interval_unit,
                next_date=recurring_service.next_date(plan),
                end_date=plan.end_date,
                account_id=plan.account_id,
                status="PAUSED" if plan.is_paused else "ACTIVE",
            ),
            repeat_on=plan.repeat_on,
            also=plan.note or "",
        )
        for plan in recurring_service.open_ones(db, user_id)
    ]
    covered = recurring_service.paid_loans(db, user_id)
    result += [
        Payment(
            "EMI",
            loan.details.id,
            loan.details.name,
            terms(
                amount=loan.details.emi,
                frequency=MONTHLY,
                interval_count=1,
                interval_unit="MONTH",
                next_date=loan.next_due,
                end_date=None,
                account_id=loan.details.account_id,
                status="ACTIVE",
            ),
            issuer=loan.details.lender,
            also=f"{loan.details.lender or ''} emi loan",
        )
        for loan in loan_service.all_of(db, user_id)
        if loan.details.emi and loan.next_due and loan.details.id not in covered
    ]
    return result


# ---------- As they will be ----------


def _resized(now: Decimal, wanted: Wanted, by: Decimal | None) -> Decimal:
    """`by` is the amount or the units that were said, whichever the payment counts in."""
    if wanted.times is not None:
        return now * wanted.times
    step = by if by is not None else now * (wanted.percent or 0) / 100
    if wanted.way == "MORE":
        return now + step
    return now - step if wanted.way == "LESS" else step


def _size(payment: Payment, wanted: Wanted, change: dict, after: dict) -> None:
    now = payment.terms
    if now.quantity is not None:
        if wanted.amount is not None:
            raise CantBe("It buys a fixed number of units, so it has no amount to change. Say how many units instead.")
        size = _resized(now.quantity, wanted, wanted.units)
        size = size.quantize(Decimal("0.000001" if payment.sip_kind == "FUND" else 1), ROUND_HALF_UP)
        if size <= 0:
            raise CantBe("Nothing would be left to buy. Stop it instead.")
        change["quantity"] = after["quantity"] = size
        after["amount"] = now.amount * size / now.quantity if now.amount else now.amount
        return
    if wanted.units is not None:
        raise CantBe("It is for a fixed amount, so it has no units to change. Say the amount instead.")
    size = _resized(now.amount, wanted, wanted.amount)
    if wanted.amount is None:  # nobody wants to pay ₹5,512.50 because of a percentage
        size = size.quantize(Decimal(1), ROUND_HALF_UP)
    if size < 1:
        raise CantBe(f"It is {rupees(now.amount)} now, so nothing would be left. Stop it instead.")
    if size >= MOST:
        raise CantBe("That amount is too large.")
    change["amount"] = after["amount"] = size


def _earliest(payment: Payment) -> date:
    """A SIP has bought what it buys today already."""
    return today() + timedelta(days=1) if payment.kind == "SIP" else today()


def _schedule(payment: Payment, wanted: Wanted, change: dict, after: dict) -> None:
    now = payment.terms
    if payment.kind == "EMI":
        raise CantBe("Your lender sets the dates of an EMI. Edit the loan to change its day.")
    count, unit = now.interval_count, now.interval_unit
    if wanted.interval is not None:
        count, unit = wanted.every or 1, wanted.interval
    first = wanted.next_date or now.next_date
    if first is None:
        raise CantBe("It is paused, so say when its next payment should be.")
    start, place = first, 0
    while first < _earliest(payment):
        place += 1
        first = occurrence(start, count, unit, place)
    if first > LATEST:
        raise CantBe("That day is too far away.")
    keeps = unit == now.interval_unit and wanted.next_date is None
    repeat_on = payment.repeat_on if keeps and unit == "MONTH" else "SAME_DAY"
    if repeat_on == "LAST_WEEKDAY" and not is_last_of_its_weekday(first):
        repeat_on = "SAME_DAY"
    change["schedule"] = NewSchedule(next_date=first, interval_count=count, interval_unit=unit, repeat_on=repeat_on)
    after |= {
        "next_date": first,
        "interval_count": count,
        "interval_unit": unit,
        "frequency": describe(count, unit, first, repeat_on),
    }


def _end(payment: Payment, wanted: Wanted, change: dict, after: dict) -> None:
    if payment.kind == "EMI":
        raise CantBe("An EMI ends when the loan is paid back.")
    if wanted.end_date is not None and wanted.end_date < today():
        raise CantBe("That end is in the past. Use Edit in its menu, which also asks about payments made since.")
    change["end_date"] = after["end_date"] = None if wanted.no_end else wanted.end_date


def _status(payment: Payment, wanted: Wanted, change: dict, after: dict) -> None:
    if payment.kind == "EMI":
        raise CantBe("An EMI can't be paused or stopped here, because your lender still expects it.")
    if wanted.status == payment.terms.status:
        raise CantBe("It is paused already." if wanted.status == "PAUSED" else "It is running already.")
    change["status"] = after["status"] = wanted.status
    if wanted.status != "ACTIVE":
        after["next_date"] = None


def _skip(payment: Payment, change: dict, after: dict) -> None:
    now = payment.terms
    if payment.kind == "EMI":
        raise CantBe("An EMI can't be skipped here, because your lender still expects it.")
    if now.status != "ACTIVE" or now.next_date is None:
        raise CantBe("It is paused, so there is nothing to skip.")
    change["skip"] = now.next_date
    after["next_date"] = occurrence(now.next_date, now.interval_count, now.interval_unit, 1, payment.repeat_on)


def work_out(payment: Payment, wanted: Wanted, accounts: dict[int, str]) -> ChangedPayment:
    """The old terms and the new ones. Raises CantBe where that makes no sense."""
    change: dict = {}
    after = dict(payment.terms)
    if wanted.has_size:
        _size(payment, wanted, change, after)
    if wanted.interval is not None or wanted.next_date is not None:
        _schedule(payment, wanted, change, after)
    if wanted.end_date is not None or wanted.no_end:
        _end(payment, wanted, change, after)
    if wanted.account_id is not None:
        change["account_id"] = after["account_id"] = wanted.account_id
        after["account_name"] = accounts.get(wanted.account_id)
    if wanted.status is not None:
        _status(payment, wanted, change, after)
    if wanted.skip:
        _skip(payment, change, after)
    after = Terms(**after)
    if after.next_date and after.end_date and after.next_date > after.end_date:
        after.next_date = None  # it has nothing left to pay
    if after == payment.terms:
        raise CantBe("It is like that already.")
    return ChangedPayment(
        kind=payment.kind,
        ref=RowId.of(TABLES[payment.kind], payment.id),
        name=payment.name,
        sip_kind=payment.sip_kind,
        issuer=payment.issuer,
        before=payment.terms,
        after=after,
        change=PaymentChange(**{_id_field(payment.kind): payment.id}, **change),
    )


def _id_field(kind: str) -> str:
    return {"SIP": "sip_id", "PAYMENT": "recurring_id", "EMI": "loan_id"}[kind]


# ---------- Saving ----------


def apply(db: Session, user_id: int, changes: list[PaymentChange], voice_request_id: int | None = None) -> None:
    """All of them or none."""
    lock_user(db, user_id)
    by_kind: dict[str, dict[int, PaymentChange]] = {"SIP": {}, "PAYMENT": {}, "EMI": {}}
    for item in changes:
        kind, number = item.key
        by_kind[kind][number] = item
    for number, item in by_kind["EMI"].items():
        _change_emi(db, user_id, number, item)
    for number, item in by_kind["PAYMENT"].items():
        _change_payment(db, user_id, number, item)
    if voice_request_id is not None:
        voice_request_service.mark_saved(db, user_id, voice_request_id)
    _change_sips(db, user_id, by_kind["SIP"])  # last, because fetching a price can save what was done so far
    db.commit()


def _given(item: PaymentChange, *names: str) -> dict:
    """Only the fields that were sent with something in them, and an end that is taken away."""
    found = {name: getattr(item, name) for name in names if getattr(item, name) is not None}
    if "end_date" in names and "end_date" in item.model_fields_set:
        found["end_date"] = item.end_date
    return found


def _change_sips(db: Session, user_id: int, items: dict[int, PaymentChange]) -> None:
    for number, item in items.items():
        if item.skip is not None:
            sip_service.skip_next(db, user_id, number, item.skip)
    wanted = {
        number: SipChange(**given)
        for number, item in items.items()
        if (given := _given(item, "amount", "quantity", "schedule", "end_date", "account_id", "status"))
    }
    if wanted:
        db.flush()
        sip_service.change_many(db, user_id, wanted)


def _change_payment(db: Session, user_id: int, number: int, item: PaymentChange) -> None:
    if item.status == "STOPPED":
        recurring_service.remove(db, user_id, number)  # what it paid stays
        return
    if item.skip is not None:
        recurring_service.skip(db, user_id, number, item.skip)
        db.flush()
    changed = _given(item, "amount", "end_date", "account_id")
    if item.schedule is not None:
        changed |= {
            "start_date": item.schedule.next_date,
            "interval_count": item.schedule.interval_count,
            "interval_unit": item.schedule.interval_unit,
            "repeat_on": item.schedule.repeat_on,
        }
    if changed:
        recurring_service.change_some(db, user_id, number, changed)
        db.flush()
    if item.status is not None:
        recurring_service.pause(db, user_id, number, item.status == "PAUSED")


def _change_emi(db: Session, user_id: int, number: int, item: PaymentChange) -> None:
    changed = _given(item, "amount", "account_id")
    if "amount" in changed:
        changed["emi"] = changed.pop("amount")
    if changed:
        loan_service.change_emi(db, user_id, number, changed)

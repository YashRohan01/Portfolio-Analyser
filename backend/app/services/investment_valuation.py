"""Turns one investment and its entries into money: invested, worth, paid out, and all of it on any past day."""

from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal

from app.calculations.accounts import Movement, replay_account
from app.calculations.bank_deposits import BankDeposit, Stated, monthly
from app.calculations.deposits import Closing, FixedDeposit, Payout, RecurringDeposit, balance
from app.calculations.holding_history import HoldingHistory
from app.calculations.ledger import Ledger, Trade, replay
from app.calculations.price_series import PriceSeries
from app.calculations.rates import RateHistory
from app.calculations.schedule import occurrences
from app.calculations.unit_prices import EstimatedPrices, coupon_dates, coupons
from app.models import InvestmentEntries, Investments
from app.services.contracts import CashFlow
from app.services.investment_types import ACCOUNT, DEPOSIT, RECURRING, TYPES, UNITS, InvestmentType
from app.utils.dates import today

ZERO = Decimal(0)


@dataclass
class Valuation:
    invested: Decimal
    value: Decimal
    realised: Decimal
    flows: list[CashFlow]
    snapshot_on: Callable[[date], tuple[Decimal, Decimal]]
    payouts: list[Payout] = field(default_factory=list)  # interest, coupons and rent received
    credited: list[tuple[date, Decimal]] = field(default_factory=list)  # interest added to an account
    maturity_value: Decimal | None = None
    next_payout: Payout | None = None
    next_instalment: date | None = None
    rate: Decimal | None = None  # percent a year, today
    ledger: Ledger | None = None
    price: Decimal | None = None
    price_date: date | None = None

    @property
    def income(self) -> Decimal:
        return sum((item.amount for item in self.payouts), ZERO)


def value_of(investment: Investments, entries: Sequence[InvestmentEntries], world: dict[str, PriceSeries]) -> Valuation:
    kind = TYPES[investment.type]
    entries = sorted(entries, key=lambda item: (item.entry_date, item.id or 0))
    if kind.method in (DEPOSIT, RECURRING):
        return _deposit(investment, kind)
    if kind.method == UNITS:
        return _units(investment, kind, entries, world.get(kind.world) if kind.world else None)
    return _account(investment, kind, entries)


def _rates(investment: Investments, kind: InvestmentType, entries: Sequence[InvestmentEntries] = ()) -> RateHistory:
    """Official rates if the type follows them, then the user's own."""
    points = list(kind.rates) if kind.follows_rates else []
    if investment.rate is not None:
        points.append((investment.start_date or date.min, investment.rate))
    points += [(item.entry_date, item.rate) for item in entries if item.kind == "RATE"]
    return RateHistory(points)


def _or(value, default):
    return default if value is None else value


def _stated(investment: Investments) -> Stated:
    details = investment.details
    current = details.get("current_amount")
    maturity = details.get("maturity_amount")
    return Stated(
        current=(date.fromisoformat(details["current_on"]), Decimal(current)) if current else None,
        maturity=Decimal(maturity) if maturity else None,
    )


def deposit_of(investment: Investments, kind: InvestmentType) -> BankDeposit:
    """A bank or company deposit, ready to be worked out."""
    start, maturity = investment.start_date, investment.maturity_date
    recurring = kind.method == RECURRING
    return BankDeposit(
        cash_in=monthly(investment.amount, start, maturity) if recurring else [(start, investment.amount)],
        rate=(investment.rate or Decimal(0)) / 100,
        start=start,
        maturity=maturity,
        compounding=kind.compounding if investment.compounding is None else investment.compounding,
        payout=investment.payout or 0,
        closing=Closing(investment.closed_on, investment.closed_amount) if investment.closed_on else None,
        stated=_stated(investment),
    )


def _deposit(investment: Investments, kind: InvestmentType) -> Valuation:
    closing = Closing(investment.closed_on, investment.closed_amount) if investment.closed_on else None
    rates = _rates(investment, kind)
    compounding = _or(investment.compounding, kind.compounding)
    if kind.by_days:
        deposit = deposit_of(investment, kind)
    elif kind.method == RECURRING:
        deposit = RecurringDeposit(
            investment.amount, rates, investment.start_date, investment.maturity_date, compounding, closing
        )
    else:
        deposit = FixedDeposit(
            investment.amount,
            rates,
            investment.start_date,
            investment.maturity_date,
            compounding,
            _or(investment.payout, kind.payout),
            kind.calendar,
            kind.multiple,
            closing,
        )
    now = balance(deposit, today())

    def snapshot_on(day: date) -> tuple[Decimal, Decimal]:
        then = balance(deposit, day)
        return then.invested, then.value

    flows = [CashFlow(on, amount) for on, amount in deposit.cash_in if on <= today()]
    flows += [CashFlow(item.on, -item.amount) for item in now.payouts]
    if closing:
        flows.append(CashFlow(closing.on, -closing.amount, is_closing=True))
    return Valuation(
        invested=now.invested,
        value=now.value,
        realised=now.realised,
        flows=flows,
        snapshot_on=snapshot_on,
        payouts=now.payouts,
        maturity_value=deposit.maturity_value,
        next_payout=None if closing else deposit.next_payout(today()),
        next_instalment=deposit.next_instalment(today()) if kind.method == RECURRING and not closing else None,
        rate=rates.on(today() if kind.follows_rates else investment.start_date) * 100,
    )


def _repeated(entry: InvestmentEntries, last: date) -> list[date]:
    if not entry.monthly:
        return [entry.entry_date]
    return [day for _, day in occurrences(entry.entry_date, 1, "MONTH", min(entry.until or last, last))]


def _income(entries: Sequence[InvestmentEntries], last: date) -> list[Payout]:
    return [Payout(day, item.amount) for item in entries if item.kind == "INCOME" for day in _repeated(item, last)]


def _account(investment: Investments, kind: InvestmentType, entries: Sequence[InvestmentEntries]) -> Valuation:
    last = min(today(), investment.closed_on or today())
    movements = [
        Movement(day, item.kind, item.amount, item.id or 0)
        for item in entries
        if item.kind in ("DEPOSIT", "WITHDRAW", "VALUE")
        for day in _repeated(item, last)
    ]
    rates = _rates(investment, kind, entries)
    account = replay_account(
        movements, today(), rates, kind.rule, kind.credit_months, investment.closed_on, investment.closed_amount or ZERO
    )
    income = _income(entries, last)
    flows = [
        CashFlow(day, item.amount if item.kind == "DEPOSIT" else -item.amount, item.id)
        for item in entries
        if item.kind in ("DEPOSIT", "WITHDRAW", "INCOME")
        for day in _repeated(item, last)
    ]
    if investment.closed_on:
        flows.append(CashFlow(investment.closed_on, -investment.closed_amount, is_closing=True))
    return Valuation(
        invested=account.invested,
        value=account.value,
        realised=account.realised,
        flows=flows,
        snapshot_on=account.on,
        payouts=income,
        credited=account.credited,
        rate=rates.on(today()) * 100 if kind.method == ACCOUNT else None,
    )


def _trade_amount(entry: InvestmentEntries) -> Decimal:
    traded = entry.quantity * entry.price
    return traded + entry.charges if entry.kind == "BUY" else traded - entry.charges


def _units(
    investment: Investments, kind: InvestmentType, entries: Sequence[InvestmentEntries], world: PriceSeries | None
) -> Valuation:
    trades = [item for item in entries if item.kind in ("BUY", "SELL")]
    ledger = replay(Trade(t.id or 0, t.kind, t.entry_date, t.quantity, _trade_amount(t)) for t in trades)
    known = [(item.entry_date, item.price) for item in trades]
    known += [(item.entry_date, item.price) for item in entries if item.kind == "VALUE"]  # wins on the same day
    redemption = (investment.maturity_date, investment.face_value) if kind.pays_back_face else None
    prices = EstimatedPrices(known, world, redemption)
    price_date, price = prices.on_or_before(today()) or (None, ledger.average_cost)

    received, following = _income(entries, today()), None
    flows = [CashFlow(t.entry_date, _trade_amount(t) if t.kind == "BUY" else -_trade_amount(t), t.id) for t in trades]
    flows += [
        CashFlow(day, -item.amount, item.id)
        for item in entries
        if item.kind == "INCOME"
        for day in _repeated(item, today())
    ]
    times = _or(investment.payout, kind.payout)
    if investment.rate is not None and times and investment.maturity_date:
        rates = _rates(investment, kind)
        maturity = investment.maturity_date
        interest = coupons(ledger, investment.face_value, rates, times, maturity, today())
        received += [Payout(on, amount) for on, amount in interest]
        flows += [CashFlow(on, -amount) for on, amount in interest]
        ahead = coupon_dates(maturity, times, today(), maturity)
        if ahead and ledger.units:
            following = Payout(ahead[0], ledger.units * investment.face_value * rates.on(ahead[0]) / times)
    received.sort(key=lambda item: item.on)
    return Valuation(
        invested=ledger.cost,
        value=ledger.units * price,
        realised=ledger.realised,
        flows=flows,
        snapshot_on=HoldingHistory(ledger, prices).on,
        payouts=received,
        maturity_value=ledger.units * investment.face_value if redemption else None,
        next_payout=following,
        rate=investment.rate,
        ledger=ledger,
        price=price,
        price_date=price_date,
    )

"""Everything that can count for a goal: funds, stocks, other investments and accounts, with what still comes in.

This is the only file about goals that knows where each of them is stored.
"""

from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.calculations.goals import each_month
from app.calculations.schedule import occurrence
from app.models import GoalLinks, InvestmentEntries, Investments, Mutual_Funds, Stocks, StockTransactions, Transactions
from app.services import (
    analysis_service,
    balance_service,
    holding_service,
    investment_service,
    recurring_service,
    sip_service,
    stock_service,
)
from app.services.contracts import Position
from app.services.investment_types import ACCOUNT, DEPOSIT, RECURRING, TYPES
from app.services.investment_valuation import Valuation
from app.utils.dates import today

ZERO = Decimal(0)
MONEY_ACCOUNT = "ACCOUNT"
SHARES, DEBT, GOLD, CASH, OTHER = "SHARES", "DEBT", "GOLD", "CASH", "OTHER"
RETURNS = {
    analysis_service.EQUITY: SHARES,
    analysis_service.DEBT: DEBT,
    analysis_service.METALS: GOLD,
    analysis_service.CASH: CASH,
}

# Which column of a link it is in, and the number there
Key = tuple[str, int]


@dataclass(frozen=True)
class Regular:
    """Money that goes in again and again, as so much a month."""

    amount: float
    start: date  # the first of it comes a month later
    until: date | None = None


@dataclass(frozen=True)
class Agreed:
    """A deposit whose worth is known up to its maturity."""

    value_on: Callable[[date], float]
    maturity: date


@dataclass
class Source:
    asset_type: str
    ref: str
    name: str
    detail: str
    returns: str
    value: Decimal
    own_rate: float | None = None  # percent a year, where it is published
    agreed: Agreed | None = None
    regular: list[Regular] = field(default_factory=list)
    inside: float = 0.0  # paid every month too, but `agreed` has it already
    sold: Decimal = ZERO  # in rupees, ever since the first purchase

    @property
    def each_month(self) -> float:
        return self.inside + sum(item.amount for item in self.regular)

    @property
    def is_gone(self) -> bool:
        """Sold or closed. An account that is empty for now is still there."""
        return self.asset_type != MONEY_ACCOUNT and self.value <= 0 and not self.regular


def key_of(link: GoalLinks) -> Key:
    columns = ("scheme_code", "stock_id", "investment_id", "account_id")
    return next((name, number) for name in columns if (number := getattr(link, name)) is not None)


def load(db: Session, user_id: int, accounts: bool = True) -> dict[Key, Source]:
    """What the user has, and the funds and stocks that a running SIP will buy."""
    found = _funds(db, user_id) | _stocks(db, user_id) | _investments(db, user_id)
    _add_sips(db, user_id, found)
    return found | (_accounts(db, user_id) if accounts else {})


def _of(position: Position, sold: Decimal) -> Source:
    return Source(
        asset_type=position.asset_type,
        ref=position.ref,
        name=position.name,
        detail=position.groups.get("category", ""),
        returns=RETURNS.get(analysis_service.kind_of(position), OTHER),
        value=position.value,
        sold=sold,
    )


def _funds(db: Session, user_id: int) -> dict[Key, Source]:
    sold = dict(
        db.execute(
            select(Transactions.scheme_code, func.sum(Transactions.amount))
            .where(Transactions.user_id == user_id, Transactions.txn_type == "SELL")
            .group_by(Transactions.scheme_code)
        ).all()
    )
    return {
        ("scheme_code", int(item.ref)): _of(item, sold.get(int(item.ref), ZERO))
        for item in holding_service.positions(db, user_id)
    }


def _stocks(db: Session, user_id: int) -> dict[Key, Source]:
    amount = StockTransactions.quantity * StockTransactions.price - StockTransactions.charges
    rows = db.execute(
        select(
            Stocks.symbol,
            Stocks.id,
            func.coalesce(func.sum(amount).filter(StockTransactions.txn_type == "SELL"), 0),
        )
        .join(StockTransactions, StockTransactions.stock_id == Stocks.id)
        .where(StockTransactions.user_id == user_id)
        .group_by(Stocks.id)
    )
    known = {symbol: (number, round(sold, 2)) for symbol, number, sold in rows}
    if not known:
        return {}
    return {
        ("stock_id", known[item.ref][0]): _of(item, known[item.ref][1]) for item in stock_service.positions(db, user_id)
    }


def _sold(investment: Investments, entries: list[InvestmentEntries]) -> Decimal:
    sold = investment.closed_amount or ZERO
    for entry in entries:
        if entry.kind == "SELL":
            sold += entry.quantity * entry.price - entry.charges
        elif entry.kind == "WITHDRAW":
            sold += entry.amount
    return round(sold, 2)


def _investments(db: Session, user_id: int) -> dict[Key, Source]:
    found = {}
    owned = [item for item in investment_service.all_of(db, user_id) if item[0].moved_to_id is None]
    for investment, valued, entries in owned:
        source = _of(investment_service.position_of(investment, valued), _sold(investment, entries))
        found["investment_id", investment.id] = source
        if investment.closed_on is None:
            _add_terms(source, investment, valued, entries)
    if found:
        for plan in recurring_service.running(db, user_id):
            if source := found.get(("investment_id", plan.investment_id)):
                source.regular.append(
                    _regular(
                        float(plan.amount),
                        plan.interval_count,
                        plan.interval_unit,
                        recurring_service.next_date(plan),
                        plan.end_date,
                    )
                )
    return found


def _add_terms(source: Source, investment: Investments, valued: Valuation, entries: list[InvestmentEntries]) -> None:
    method = TYPES[investment.type].method
    if method in (DEPOSIT, RECURRING):
        if investment.maturity_date > today():
            source.agreed = Agreed(lambda day: float(valued.snapshot_on(day)[1]), investment.maturity_date)
            source.own_rate = float(valued.rate)
        if valued.next_instalment:
            source.inside = float(investment.amount)
    elif method == ACCOUNT and valued.rate:
        source.own_rate = float(valued.rate)
    source.regular += [
        Regular(float(entry.amount), today(), entry.until)
        for entry in entries
        if entry.kind == "DEPOSIT" and entry.monthly and (entry.until is None or entry.until > today())
    ]


def _regular(
    amount: float, count: int, unit: str, following: date | None, end: date | None, skips_weekends: bool = False
) -> Regular:
    """One that starts later begins to count one step before its first payment."""
    start = max(today(), occurrence(following, -count, unit, 1)) if following else today()
    return Regular(each_month(amount, count, unit, skips_weekends), start, end)


def _add_sips(db: Session, user_id: int, found: dict[Key, Source]) -> None:
    sips = [sip for sip in sip_service.list_all(db, user_id) if sip.status == "ACTIVE"]
    funds = {sip.scheme_code for sip in sips if sip.scheme_code and ("scheme_code", sip.scheme_code) not in found}
    symbols = {sip.symbol for sip in sips if sip.symbol}
    categories = _categories(db, funds)
    numbers = (
        dict(db.execute(select(Stocks.symbol, Stocks.id).where(Stocks.symbol.in_(symbols))).all()) if symbols else {}
    )
    for sip in sips:
        if sip.scheme_code:
            key, category = ("scheme_code", sip.scheme_code), categories.get(sip.scheme_code, "")
            asset_type, ref = holding_service.ASSET_TYPE, str(sip.scheme_code)
        else:
            key, category = ("stock_id", numbers[sip.symbol]), stock_service.ETFS if sip.kind == "ETF" else "Stocks"
            asset_type, ref = stock_service.ASSET_TYPE, sip.symbol
        if key not in found:  # it hasn't bought anything yet
            kind = analysis_service.EQUITY if sip.kind == "STOCK" else analysis_service.fund_kind(category, sip.name)
            found[key] = Source(asset_type, ref, sip.name, category, RETURNS.get(kind, OTHER), ZERO)
        found[key].regular.append(
            _regular(
                float(sip.amount),
                sip.interval_count,
                sip.interval_unit,
                sip.next_date,
                sip.end_date,
                skips_weekends=sip.interval_unit == "DAY",
            )
        )


def _categories(db: Session, codes: set[int]) -> dict[int, str]:
    if not codes:
        return {}
    named = select(Mutual_Funds.scheme_code, func.coalesce(Mutual_Funds.category, ""))
    return dict(db.execute(named.where(Mutual_Funds.scheme_code.in_(codes))).all())


def _accounts(db: Session, user_id: int) -> dict[Key, Source]:
    book = balance_service.book(db, user_id)
    return {
        ("account_id", account.id): Source(
            MONEY_ACCOUNT, account.public_id, account.name, account.bank or "Account", CASH, book.balance(account.id)
        )
        for account in book.accounts.values()
        if account.type != "CREDIT_CARD" and account.closed_on is None
    }


def totals(links: list[GoalLinks]) -> dict[Key, Decimal]:
    """How much of each thing these links take: percent of an investment, rupees of an account."""
    taken: dict[Key, Decimal] = defaultdict(Decimal)
    for link in links:
        taken[key_of(link)] += link.amount if link.share is None else link.share
    return taken

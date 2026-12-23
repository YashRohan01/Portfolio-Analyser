"""Deposits, provident funds, bonds, metals and the rest seen together: all of them, or those of one type.

investment_service knows about one investment at a time. The money is added up by portfolio_service, so these totals
are the same as everywhere else.
"""

from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from dateutil.relativedelta import relativedelta
from sqlalchemy.orm import Session

from app.models import InvestmentEntries, Investments
from app.schemas.investments import ContributionOut, InvestmentRow, KindTotals, OverviewOut, PayoutOut
from app.schemas.pages import Page, PageRequest
from app.schemas.portfolio import UpcomingOut
from app.services import investment_service, portfolio_service
from app.services.contracts import CashFlow, Chosen, Position
from app.services.investment_service import BALANCE_SO_FAR
from app.services.investment_types import RECURRING, TYPES, UNITS, InvestmentType
from app.services.investment_valuation import Valuation
from app.utils.dates import financial_year, today

ZERO = Decimal(0)
FEW = 5
A_YEAR = relativedelta(years=1)


@dataclass
class Owned:
    row: Investments
    valued: Valuation
    entries: list[InvestmentEntries]
    position: Position

    @property
    def kind(self) -> InvestmentType:
        return TYPES[self.row.type]

    @property
    def is_running(self) -> bool:
        """Also while nothing was paid in yet. Metals and shares are never closed, but can all be sold."""
        return self.row.closed_on is None and (self.position.is_open or not self.valued.flows)

    @property
    def matures_on(self) -> date | None:
        return self.row.maturity_date if self.is_running and self.position.value else None

    def label_of(self, flow: CashFlow) -> str | None:
        return next((entry.label for entry in self.entries if entry.id == flow.entry_id), None)

    def paid_since(self, start: date) -> Decimal:
        """Without the balance an account had when it was added, which was paid in over many years."""
        paid = [flow for flow in self.valued.flows if flow.amount > 0 and flow.on >= start]
        return sum((flow.amount for flow in paid if self.label_of(flow) != BALANCE_SO_FAR), ZERO)

    def earned_since(self, start: date) -> Decimal:
        """What it grew by and paid out, without the money that was added."""
        before = self.valued.snapshot_on(start - relativedelta(days=1))[1]
        added = sum((flow.amount for flow in self.valued.flows if flow.on >= start), ZERO)
        return self.valued.value - before - added


def _owned(db: Session, user_id: int) -> list[Owned]:
    return [
        Owned(row, valued, entries, investment_service.position_of(row, valued))
        for row, valued, entries in investment_service.all_of(db, user_id)
    ]


def _choose(items: list[Owned], chosen: Chosen) -> list[Owned]:
    """`state` goes by whether it is running, so that an empty account isn't taken for a closed one."""
    place_and_kind = Chosen(chosen.kinds, chosen.places)
    return [
        item
        for item in items
        if place_and_kind.includes(item.position)
        and (chosen.state is None or item.is_running == (chosen.state == "open"))
    ]


def rows(db: Session, user_id: int, chosen: Chosen, paging: PageRequest) -> Page[InvestmentRow]:
    items = _choose(_owned(db, user_id), chosen)
    items.sort(key=lambda item: (not item.is_running, item.matures_on or date.max, -item.position.value))
    start = financial_year(today())
    page = items[paging.offset : paging.offset + paging.limit]
    return Page(total=len(items), items=[_row(item, start) for item in page])


def _row(item: Owned, start: date) -> InvestmentRow:
    said = [entry.entry_date for entry in item.entries if entry.kind == "VALUE"]
    payout = item.valued.next_payout
    return InvestmentRow(
        **investment_service.totals(item.row, item.valued, item.entries).__dict__,
        paid_this_year=item.paid_since(start),
        earned_this_year=item.earned_since(start),
        instalment=item.row.amount if item.kind.method == RECURRING else None,
        next_instalment=item.valued.next_instalment,
        next_payout=payout and PayoutOut(on=payout.on, amount=payout.amount),
        valued_on=max(said, default=None),
    )


def overview(db: Session, user_id: int, chosen: Chosen) -> OverviewOut:
    everything = _owned(db, user_id)
    items = _choose(everything, chosen)
    running = [item for item in items if item.is_running]
    start = financial_year(today())
    payouts = [item.valued.next_payout for item in running if item.valued.next_payout]
    first = min(payouts, key=lambda payout: payout.on, default=None)
    instalments = [item for item in running if item.valued.next_instalment]
    # One after the maturity date is worth its last value until it is closed
    maturing = sorted((item for item in running if item.matures_on), key=lambda item: item.matures_on)
    final = [item.valued.maturity_value for item in running if item.valued.maturity_value is not None]
    return OverviewOut(
        totals=portfolio_service.totals_of(_with_money(items)),
        count=len(running),
        closed=sum(not item.is_running for item in everything),
        places=sorted({item.row.institution for item in everything if item.row.institution}, key=str.lower),
        kinds=_kinds(items),
        year_start=start,
        paid_this_year=sum((item.paid_since(start) for item in items), ZERO),
        earned_this_year=sum((item.earned_since(start) for item in items), ZERO),
        yearly_limit=running[0].kind.yearly_limit if len(running) == 1 else None,
        average_rate=_average_rate(running),
        maturity_value=sum(final, ZERO) if final else None,
        maturing_soon=sum((_at_maturity(item) for item in maturing if item.matures_on <= today() + A_YEAR), ZERO),
        maturities=[
            UpcomingOut(
                what="MATURITY",
                ref=item.row.public_id,
                name=item.row.name,
                detail=item.kind.name,
                on=item.matures_on,
                amount=item.valued.maturity_value,
            )
            for item in maturing[:FEW]
        ],
        instalments=sum((item.row.amount for item in instalments), ZERO),
        next_instalment=min((item.valued.next_instalment for item in instalments), default=None),
        next_payout=first and PayoutOut(on=first.on, amount=first.amount),
        units=_units(running),
        contributions=_contributions(items),
    )


def _with_money(items: list[Owned]) -> list[Position]:
    """An empty account has no part in the portfolio."""
    return [item.position for item in items if item.valued.flows]


def _at_maturity(item: Owned) -> Decimal:
    known = item.valued.maturity_value
    return item.position.value if known is None else known


def _kinds(items: list[Owned]) -> list[KindTotals]:
    groups = defaultdict(list)
    for item in items:
        groups[item.kind].append(item)
    whole = sum((item.position.value for item in items), ZERO)
    result = []
    for kind, group in groups.items():
        totals = portfolio_service.totals_of(_with_money(group))
        result.append(
            KindTotals(
                key=kind.key,
                name=kind.short,
                count=sum(item.is_running for item in group),
                invested=totals.invested,
                value=totals.value,
                total_gain=totals.total_gain,
                gain_ratio=totals.gain_ratio,
                share=totals.value / whole if whole else None,
            )
        )
    return sorted(result, key=lambda item: -item.value)


def _average_rate(running: list[Owned]) -> Decimal | None:
    rated = [(item.valued.rate, item.position.value) for item in running if item.valued.rate is not None]
    whole = sum((value for _, value in rated), ZERO)
    return sum((rate * value for rate, value in rated), ZERO) / whole if whole else None


def _units(running: list[Owned]) -> Decimal | None:
    if len({item.kind for item in running}) != 1 or running[0].kind.method != UNITS:
        return None
    return sum((item.position.units for item in running), ZERO)


def _contributions(items: list[Owned]) -> list[ContributionOut]:
    """Who paid in how much, for one type that keeps the shares apart, such as EPF."""
    kinds = {item.kind for item in items}
    if len(kinds) != 1 or not items[0].kind.labels:
        return []
    amounts: dict[str, Decimal] = defaultdict(Decimal)
    for item in items:
        for flow in item.valued.flows:
            if flow.amount > 0:
                amounts[item.label_of(flow) or "Other"] += flow.amount
    order = [*items[0].kind.labels, BALANCE_SO_FAR, "Other"]
    return [ContributionOut(name=name, amount=amounts[name]) for name in order if amounts[name]]

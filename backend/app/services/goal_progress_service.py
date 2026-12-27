"""Works out for each goal what counts for it, what that can become, and what is missing."""

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal

from app.calculations import goals as sums
from app.calculations.goals import Fixed, Lump, Monthly, PastReturns, Piece, Target
from app.calculations.sampling import sample_dates
from app.models import GoalLinks, Goals, ReturnAssumptions
from app.schemas.goals import GoalOut, GoalPoint, LinkOut, PastOut
from app.services import nav_service
from app.services.benchmark_service import BENCHMARKS
from app.services.goal_sources import CASH, DEBT, GOLD, MONEY_ACCOUNT, OTHER, SHARES, Key, Source, key_of
from app.utils.dates import today

ZERO = Decimal(0)
DONE, NOTHING_LINKED = "DONE", "NOTHING_LINKED"
# Percent a year until the user says otherwise, and how far the low and the high estimate are from it
USUAL = {SHARES: 10.0, DEBT: 6.5, GOLD: 6.0, CASH: 3.0, OTHER: 6.0}
SPREAD = {SHARES: 4.0, DEBT: 1.0, GOLD: 3.0, CASH: 0.5, OTHER: 2.0}
LATEST = date(2100, 1, 1)
POINTS = 40
LOW, MIDDLE, HIGH = -1, 0, 1
INDEX = BENCHMARKS["NIFTY50"]


def rates_of(row: ReturnAssumptions | None) -> dict[str, float]:
    return {kind: float(getattr(row, kind.lower())) for kind in USUAL} if row else dict(USUAL)


@dataclass
class Counted:
    """One link with what is behind it."""

    link: GoalLinks
    source: Source
    value: float  # today, only the part that counts
    rate: float  # percent a year

    @property
    def part(self) -> float:
        return float(self.link.share) / 100 if self.link.share is not None else 1.0

    @property
    def each_month(self) -> float:
        regular = sum(item.amount for item in self.source.regular) if self.link.counts_regular else 0
        return self.part * (regular + self.source.inside) if self.link.share is not None else 0

    @property
    def sold(self) -> Decimal | None:
        if self.link.share is None or self.source.sold <= (self.link.sold_seen or ZERO):
            return None
        return round((self.source.sold - (self.link.sold_seen or ZERO)) * self.link.share / 100, 2)

    def pieces(self, rates: dict[str, float], side: int) -> list[Piece]:
        now = today()
        assumed = (rates[self.source.returns] + side * SPREAD[self.source.returns]) / 100
        rate = self.source.own_rate / 100 if self.source.own_rate is not None else assumed
        part = self.part
        if agreed := self.source.agreed:
            result: list[Piece] = [Fixed(lambda day: part * agreed.value_on(day), agreed.maturity, assumed, now)]
        else:
            result = [Lump(self.value, rate, now)]
        if self.link.counts_regular and self.link.share is not None:
            result += [Monthly(part * item.amount, rate, item.start, item.until) for item in self.source.regular]
        return result


@dataclass
class Progress:
    goal: Goals
    counted: list[Counted]
    rates: dict[str, float]
    pieces: dict[int, list[Piece]] = field(default_factory=dict)  # for the low, middle and high estimate

    def __post_init__(self) -> None:
        for side in (LOW, MIDDLE, HIGH):
            found = [piece for item in self.counted for piece in item.pieces(self.rates, side)]
            if self.goal.monthly:
                rate = (self.rates[self.goal.monthly_in] + side * SPREAD[self.goal.monthly_in]) / 100
                found.append(Monthly(float(self.goal.monthly), rate, today()))
            self.pieces[side] = found

    @property
    def target(self) -> Target:
        return Target(float(self.goal.target_amount), float(self.goal.inflation) / 100, self.goal.priced_on)

    def out(self) -> GoalOut:
        goal, now = self.goal, today()
        is_due = goal.target_date <= now
        day = max(goal.target_date, now)
        needed = self.target.on(goal.target_date)
        low, expected, high = (sums.total(self.pieces[side], day) for side in (LOW, MIDDLE, HIGH))
        each_month = float(goal.monthly) + sum(item.each_month for item in self.counted)
        status = sums.status_of(expected, needed)
        if goal.done_on:
            status = DONE
        elif not self.pieces[MIDDLE]:
            status = NOTHING_LINKED
        more = later = None
        if status not in (DONE, sums.ON_TRACK) and not is_due:
            more = sums.more_each_month(needed - expected, self.rates[goal.monthly_in] / 100, now, day)
            if status != NOTHING_LINKED:
                later = sums.later_date(self.pieces[MIDDLE], self.target, day, LATEST)
        return GoalOut(
            id=goal.id,
            kind=goal.kind,
            name=goal.name,
            target_amount=goal.target_amount,
            priced_on=goal.priced_on,
            target_date=goal.target_date,
            inflation=goal.inflation,
            monthly=goal.monthly,
            monthly_in=goal.monthly_in,
            done_on=goal.done_on,
            status=status,
            is_due=is_due,
            target=Decimal(needed),
            now=Decimal(sum(item.value for item in self.counted)),
            each_month=Decimal(each_month),
            expected=Decimal(expected),
            low=Decimal(low),
            high=Decimal(high),
            reached=Decimal(expected / needed),
            more_each_month=None if more is None else Decimal(more),
            enough_on=later,
            sold=0 if goal.done_on else sum(item.sold is not None for item in self.counted),
        )

    def links(self) -> list[LinkOut]:
        return [
            LinkOut(
                id=item.link.id,
                asset_type=item.source.asset_type,
                ref=item.source.ref,
                name=item.source.name,
                detail=item.source.detail,
                share=item.link.share,
                amount=item.link.amount,
                counts_regular=item.link.counts_regular,
                value=Decimal(item.value),
                each_month=Decimal(item.each_month),
                rate=Decimal(item.rate),
                rate_is_own=item.source.own_rate is not None,
                matures_on=item.source.agreed.maturity if item.source.agreed else None,
                is_gone=item.source.is_gone,
                sold=None if self.goal.done_on else item.sold,
            )
            for item in sorted(self.counted, key=lambda item: (-item.value, item.source.name))
        ]

    def points(self) -> list[GoalPoint]:
        """From today to the date of the goal, for the graph."""
        if self.goal.target_date <= today() or self.goal.done_on:
            return []
        return [
            GoalPoint(
                date=day,
                low=round(sums.total(self.pieces[LOW], day), 2),
                expected=round(sums.total(self.pieces[MIDDLE], day), 2),
                high=round(sums.total(self.pieces[HIGH], day), 2),
                target=round(self.target.on(day), 2),
            )
            for day in sample_dates(today(), self.goal.target_date, POINTS)
        ]


def in_order(goals: Sequence[Goals]) -> list[Goals]:
    """The most important first, and those that are done at the end."""
    return sorted(goals, key=lambda goal: (goal.done_on is not None, goal.priority, goal.id or 0))


def work_out(
    goals: Sequence[Goals],
    links: dict[Goals, list[GoalLinks]],
    sources: dict[Key, Source],
    rates: dict[str, float],
) -> list[Progress]:
    """All goals together, because the first ones take from an account before the later ones."""
    left = {key: float(source.value) for key, source in sources.items() if source.asset_type == MONEY_ACCOUNT}
    result = []
    for goal in in_order(goals):
        counted: dict[Goals, list[Counted]] = defaultdict(list)
        for link in links[goal]:
            key = key_of(link)
            source = sources.get(key)
            if source is None:  # an account that was closed since
                continue
            if key in left:
                value = min(float(link.amount), max(0.0, left[key]))
                if goal.done_on is None:
                    left[key] -= value
            else:
                value = float(source.value * link.share / 100)
            rate = source.own_rate if source.own_rate is not None else rates[source.returns]
            counted[goal].append(Counted(link, source, value, rate))
        result.append(Progress(goal, counted[goal], rates))
    return result


def past(goal: Goals) -> PastOut | None:
    """What an index fund really brought over as many years as are left. Only a fact, never a forecast."""
    years = round(sums.years_between(today(), goal.target_date))
    if goal.done_on or years < 1:
        return None
    longest = max((nav_service.history_or_empty(code) for code in INDEX.scheme_codes), key=lambda item: len(item.dates))
    found: PastReturns | None = sums.past_returns(longest, years)
    if found is None:
        return None
    return PastOut(
        index=INDEX.name, years=years, low=found.low, middle=found.middle, high=found.high, since=found.since
    )

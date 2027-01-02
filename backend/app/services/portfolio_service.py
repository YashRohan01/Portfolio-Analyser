"""Merges every kind of investment into one portfolio.

This is the only file that knows about all of them. Each provider returns Positions.
"""

import re
from collections import defaultdict
from collections.abc import Callable
from datetime import date, timedelta
from decimal import Decimal
from math import inf

from sqlalchemy.orm import Session

from app.calculations.returns import xirr
from app.calculations.sampling import sample_dates
from app.core.errors import InvalidRequest, NotFound
from app.schemas.pages import PAGE_SIZE, PageRequest, cut
from app.schemas.portfolio import (
    AllocationOut,
    BenchmarkOut,
    ComparedHolding,
    ComparedPoint,
    HoldingOut,
    HoldingPage,
    PeriodOut,
    SliceOut,
    SummaryOut,
    TimelineOut,
    TimelinePoint,
    TotalsOut,
    TradedOut,
    UpcomingOut,
    UpcomingPage,
)
from app.schemas.sips import SipKind
from app.services import benchmark_service, holding_service, investment_service, sip_service, stock_service
from app.services.benchmark_service import BENCHMARKS
from app.services.contracts import CashFlow, Chosen, Position
from app.utils.dates import today

PROVIDERS: dict[str, Callable[[Session, int], list[Position]]] = {
    holding_service.ASSET_TYPE: holding_service.positions,
    stock_service.ASSET_TYPE: stock_service.positions,
    investment_service.ASSET_TYPE: investment_service.positions,
}

ZERO = Decimal(0)
EVERYTHING = Chosen()
YEAR = timedelta(days=365)
TREND_POINTS = 24
SOON = timedelta(days=5)  # closer than this, a payment is worth a reminder


def positions(
    db: Session, user_id: int, asset_type: str | None = None, ref: str | None = None, chosen: Chosen = EVERYTHING
) -> list[Position]:
    if asset_type is not None and asset_type not in PROVIDERS:
        raise NotFound("Unknown type of investment")
    wanted = [asset_type] if asset_type else list(PROVIDERS)
    found = [position for key in wanted for position in PROVIDERS[key](db, user_id)]
    if ref is not None:
        found = [position for position in found if position.ref == ref]
        if not found:
            raise NotFound("You don't have this investment")
    return [position for position in found if chosen.includes(position)]


def _flows(items: list[Position]) -> list[CashFlow]:
    return [flow for item in items for flow in item.flows]


def yearly_return(flows: list[CashFlow], value: Decimal, on: date | None = None) -> float | None:
    on = on or today()
    return xirr([*((flow.on, -flow.amount) for flow in flows if flow.on <= on), (on, value)])


def _ratio(part: Decimal, whole: Decimal) -> Decimal | None:
    return part / whole if whole else None


def totals_of(items: list[Position]) -> TotalsOut:
    invested = sum((item.invested for item in items), ZERO)
    value = sum((item.value for item in items), ZERO)
    put_in = sum((flow.amount for flow in _flows(items) if flow.amount > 0), ZERO)
    gain = sum((item.gain for item in items), ZERO)
    return TotalsOut(
        invested=invested,
        value=value,
        unrealised_gain=value - invested,
        realised_gain=sum((item.realised for item in items), ZERO),
        income=sum((item.income for item in items), ZERO),
        total_gain=gain,
        gain_ratio=_ratio(gain, put_in),
        yearly_return=yearly_return(_flows(items), value),
    )


def summary(db: Session, user_id: int, asset_type: str | None = None) -> SummaryOut:
    return summary_of(positions(db, user_id, asset_type))


def summary_of(items: list[Position]) -> SummaryOut:
    by_type = defaultdict(list)
    for item in items:
        by_type[item.asset_type].append(item)
    return SummaryOut(
        total=totals_of(items),
        by_asset_type={key: totals_of(group) for key, group in by_type.items()},
        holding_count=sum(item.is_open for item in items),
    )


def category_of(item: Position) -> str:
    """AMFI writes "Equity Scheme - Large Cap Fund", or "Equity Schemes - ...". The second part says enough."""
    return re.sub(r"^.*? Schemes? - ", "", item.groups.get("category", "Other"))


SORT_KEYS: dict[str, Callable[[HoldingOut], object]] = {
    "name": lambda item: item.name.lower(),
    "invested": lambda item: item.invested,
    "value": lambda item: item.value,
    "total_gain": lambda item: item.total_gain,
    "yearly_return": lambda item: item.yearly_return if item.yearly_return is not None else -inf,
    "share": lambda item: item.value,
}


def holdings_page(
    db: Session,
    user_id: int,
    paging: PageRequest,
    asset_type: str | None = None,
    text: str = "",
    category: str | None = None,
    sort: str = "value",
    ascending: bool = False,
    chosen: Chosen = EVERYTHING,
) -> HoldingPage:
    """What the user holds, searched and sorted."""
    return page_of(positions(db, user_id, asset_type, chosen=chosen), paging, text, category, sort, ascending)


def page_of(
    owned: list[Position],
    paging: PageRequest,
    text: str = "",
    category: str | None = None,
    sort: str = "value",
    ascending: bool = False,
) -> HoldingPage:
    """Whatever is fully sold comes last."""
    everything = _listed(owned)
    words = text.lower().split()
    found = [
        item
        for item in everything
        if (not category or item.category == category) and all(word in _searched(item) for word in words)
    ]
    found.sort(key=SORT_KEYS[sort], reverse=not ascending)
    found.sort(key=lambda item: not item.is_open)
    page = cut(found, paging)
    by_key = {(item.asset_type, item.ref): item for item in owned}
    for item in page.items:
        item.trend = _trend(by_key[item.asset_type, item.ref])
    return HoldingPage(
        total=page.total,
        items=page.items,
        held=len(everything),
        categories=sorted({item.category for item in everything}),
    )


def _searched(item: HoldingOut) -> str:
    """A share is also found by its symbol. The other refs are ids that nobody types."""
    return (f"{item.name} {item.ref}" if item.asset_type == stock_service.ASSET_TYPE else item.name).lower()


def _trend(item: Position) -> list[float]:
    """The gain of the last year, for a small graph. Money added or taken out doesn't bend it, as it would the value."""
    if not item.is_open or not item.flows:
        return []
    end = today()
    days = sample_dates(_start(item.flows, end - YEAR), end, max_points=TREND_POINTS)
    past = [item.snapshot_on(day) for day in days]
    return [round(float(snapshot.value - snapshot.invested), 2) for snapshot in past]


def holdings(db: Session, user_id: int, asset_type: str | None = None) -> list[HoldingOut]:
    return _listed(positions(db, user_id, asset_type))


def _listed(items: list[Position]) -> list[HoldingOut]:
    total = sum((item.value for item in items), ZERO)
    result = [
        HoldingOut(
            asset_type=item.asset_type,
            ref=item.ref,
            name=item.name,
            category=category_of(item),
            issuer=item.groups.get("issuer"),
            units=item.units,
            price=item.price,
            price_date=item.price_date,
            invested=item.invested,
            value=item.value,
            realised_gain=item.realised,
            income=item.income,
            total_gain=item.gain,
            gain_ratio=_ratio(item.gain, sum((flow.amount for flow in item.flows if flow.amount > 0), ZERO)),
            yearly_return=yearly_return(item.flows, item.value),
            share=_ratio(item.value, total),
            is_open=item.is_open,
            traded=item.traded and TradedOut.model_validate(item.traded),
        )
        for item in items
    ]
    return sorted(result, key=lambda item: (not item.is_open, -item.value))


def allocation(db: Session, user_id: int, asset_type: str | None = None, chosen: Chosen = EVERYTHING) -> AllocationOut:
    """How the current value is split. This is the diversification view."""
    return allocation_of(positions(db, user_id, asset_type, chosen=chosen))


def allocation_of(owned: list[Position]) -> AllocationOut:
    items = [item for item in owned if item.value > 0]
    return AllocationOut(**{group: _split(items, group) for group in AllocationOut.model_fields})


def _split(items: list[Position], group: str) -> list[SliceOut]:
    totals: dict[str, Decimal] = defaultdict(Decimal)
    for item in items:
        label = item.asset_type if group == "asset_type" else item.name
        totals[category_of(item) if group == "category" else item.groups.get(group, label)] += item.value
    whole = sum(totals.values(), ZERO)
    slices = sorted(totals.items(), key=lambda pair: -pair[1])
    if len(slices) > PAGE_SIZE:
        rest = slices[PAGE_SIZE - 1 :]
        slices = [*slices[: PAGE_SIZE - 1], (f"{len(rest)} others", sum((value for _, value in rest), ZERO))]
    return [SliceOut(name=name, value=value, share=value / whole) for name, value in slices]


def upcoming(db: Session, user_id: int, paging: PageRequest) -> UpcomingPage:
    """SIP purchases, instalments, interest and maturities in one list, nearest first."""
    items = [
        UpcomingOut(
            what="SIP",
            ref=sip.id,
            name=sip.name,
            detail=sip.frequency,
            on=on,
            amount=sip.amount,
            is_estimate=sip.quantity is not None,
        )
        for sip in sip_service.list_all(db, user_id)
        if (on := sip.next_date) is not None
    ]
    items += investment_service.upcoming(db, user_id)
    items.sort(key=lambda item: item.on)
    page = cut(items, paging)
    return UpcomingPage(
        total=page.total,
        items=page.items,
        soon=sum(item.what != "INTEREST" and today() <= item.on < today() + SOON for item in items),
        overdue=sum(item.what == "MATURITY" and item.on < today() for item in items),
    )


# ---------- Graphs ----------


def _start(flows: list[CashFlow], since: date | None) -> date:
    first = min(flow.on for flow in flows)
    return max(first, since) if since else first


def _end(since: date | None, until: date | None) -> date:
    if since and until and since > until:
        raise InvalidRequest("The first day of the period is after the last one")
    return min(until, today()) if until else today()


def _period(items: list[Position], start: date, end: date) -> PeriodOut:
    """The gain of a period is what the value grew by, without the money that was added."""
    flows = _flows(items)
    from_nothing = start <= min(flow.on for flow in flows)
    inside = [flow for flow in flows if (from_nothing or flow.on > start) and flow.on <= end]
    before = ZERO if from_nothing else sum((item.snapshot_on(start).value for item in items), ZERO)
    after = sum((item.snapshot_on(end).value for item in items), ZERO)
    added = sum((flow.amount for flow in inside), ZERO)
    put_in = sum((flow.amount for flow in inside if flow.amount > 0), ZERO)
    gain = after - before - added
    return PeriodOut(
        start=start,
        end=end,
        start_value=before,
        end_value=after,
        added=added,
        gain=gain,
        gain_ratio=_ratio(gain, before + put_in),
    )


def timeline(
    db: Session,
    user_id: int,
    asset_type: str | None = None,
    ref: str | None = None,
    benchmarks: list[str] | None = None,
    since: date | None = None,
    until: date | None = None,
    chosen: Chosen = EVERYTHING,
) -> TimelineOut:
    """Money invested against its value over time, next to the same money in each index."""
    return compare(positions(db, user_id, asset_type, ref, chosen), benchmarks or [], since, until)


def compare(
    items: list[Position], benchmarks: list[str], since: date | None = None, until: date | None = None
) -> TimelineOut:
    end = _end(since, until)
    flows = _flows(items)
    if not flows or _start(flows, since) > end:
        return TimelineOut(points=[], benchmarks=[])
    start = _start(flows, since)
    dates = sample_dates(start, end)
    points = {day: TimelinePoint(date=day, invested=0, value=0, benchmarks={}) for day in dates}
    for item in items:
        for day, point in points.items():
            snapshot = item.snapshot_on(day)
            point.invested += float(snapshot.invested)
            point.value += float(snapshot.value)

    results = []
    for key in benchmarks:
        benchmark = BENCHMARKS.get(key)
        if benchmark is None:
            raise NotFound(f"Unknown index {key}")
        copy = benchmark_service.copy_into_index(benchmark, flows)
        if copy is None:
            results.append(BenchmarkOut(key=key, name=benchmark.name, available=False))
            continue
        for day, point in points.items():
            point.benchmarks[key] = round(float(copy.value_on(day)), 2)
        value = copy.value_on(end)
        results.append(
            BenchmarkOut(
                key=key,
                name=benchmark.name,
                available=True,
                value=value,
                yearly_return=yearly_return(flows, value, end),
            )
        )
    for point in points.values():
        point.invested, point.value = round(point.invested, 2), round(point.value, 2)
    return TimelineOut(points=list(points.values()), benchmarks=results, period=_period(items, start, end))


def _value_since_first_flow(item: Position, day: date) -> float | None:
    """Empty before the first purchase, so the line starts there instead of at zero."""
    if day < min(flow.on for flow in item.flows):
        return None
    return round(float(item.snapshot_on(day).value), 2)


def timeline_by_holding(
    db: Session,
    user_id: int,
    asset_type: str | None = None,
    since: date | None = None,
    until: date | None = None,
    top: int = 7,
    chosen: Chosen = EVERYTHING,
) -> list[dict]:
    """The value of each holding over time. The largest get their own line, the rest become Other."""
    return _lines(positions(db, user_id, asset_type, chosen=chosen), since, until, top)


def _lines(items: list[Position], since: date | None, until: date | None = None, top: int = 7) -> list[dict]:
    end = _end(since, until)
    items = sorted(items, key=lambda item: (-item.value, item.name))
    if not items:
        return []
    dates = sample_dates(_start(_flows(items), since), end)
    lines = [
        {
            "name": item.name,
            "ref": item.ref,
            "asset_type": item.asset_type,
            "points": [{"date": day, "value": _value_since_first_flow(item, day)} for day in dates],
        }
        for item in items
    ]
    if len(lines) <= top + 1:
        return lines
    rest = lines[top:]
    other = [
        {"date": day, "value": round(sum(line["points"][index]["value"] or 0 for line in rest), 2)}
        for index, day in enumerate(dates)
    ]
    return [*lines[:top], {"name": f"{len(rest)} others", "ref": None, "asset_type": None, "points": other}]


def side_by_side(
    db: Session, user_id: int, keys: list[str], since: date | None = None, until: date | None = None
) -> list[ComparedHolding]:
    """Chosen holdings in one graph, in the order they were asked for. A key is such as MUTUAL_FUND:122639."""
    end = _end(since, until)
    wanted = [key.partition(":")[::2] for key in dict.fromkeys(keys)]
    owned = {
        (item.asset_type, item.ref): item
        for asset_type in dict.fromkeys(kind for kind, _ in wanted)
        for item in positions(db, user_id, asset_type)
        if item.flows
    }
    if missing := [key for key in wanted if key not in owned]:
        raise NotFound(f"You don't have {'these investments' if len(missing) > 1 else 'this investment'}")
    chosen = [owned[key] for key in wanted]
    dates = sample_dates(_start(_flows(chosen), since), end)
    return [
        ComparedHolding(
            name=item.name,
            ref=item.ref,
            asset_type=item.asset_type,
            points=[_compared_point(item, day) for day in dates],
            period=_period([item], start, end) if (start := _start(item.flows, since)) <= end else None,
        )
        for item in chosen
    ]


def _compared_point(item: Position, day: date) -> ComparedPoint:
    if day < min(flow.on for flow in item.flows):
        return ComparedPoint(date=day, value=None, gain=None)
    snapshot = item.snapshot_on(day)
    gain = _ratio(snapshot.value - snapshot.invested, snapshot.invested)
    return ComparedPoint(
        date=day,
        value=round(float(snapshot.value), 2),
        gain=None if gain is None else round(float(gain), 6),
    )


# ---------- SIPs ----------

LUMP_SUM = "LUMP_SUM"


def _sips(db: Session, user_id: int, kind: SipKind | None) -> list[Position]:
    return [item for item in sip_service.positions(db, user_id) if kind in (None, item.groups["kind"])]


def sip_timeline(
    db: Session,
    user_id: int,
    sip_id: int | None = None,
    benchmarks: list[str] | None = None,
    since: date | None = None,
    until: date | None = None,
    kind: SipKind | None = None,
) -> TimelineOut:
    """One SIP, or all of them (of one kind) together, next to each index and to investing it all on day one."""
    items = _sips(db, user_id, kind) if sip_id is None else sip_service.positions(db, user_id, sip_id)
    result = compare(items, benchmarks or [], since, until)
    copies = [_lump_sum(item) for item in items]
    if not result.points or not copies or None in copies:
        return result
    for point in result.points:
        point.benchmarks[LUMP_SUM] = round(sum(float(copy.value_on(point.date)) for copy in copies), 2)
    end = result.points[-1].date
    value = sum((copy.value_on(end) for copy in copies), ZERO)
    flows = [flow for item in items for flow in _all_on_day_one(item)]
    result.benchmarks.append(
        BenchmarkOut(
            key=LUMP_SUM,
            name="All at once on day one",
            available=True,
            value=value,
            yearly_return=yearly_return(flows, value, end),
        )
    )
    return result


def _all_on_day_one(item: Position) -> list[CashFlow]:
    paid = [flow for flow in item.flows if flow.amount > 0]  # dividends came back, nobody put them in
    return [CashFlow(min(flow.on for flow in paid), sum((flow.amount for flow in paid), ZERO))]


def _lump_sum(item: Position) -> benchmark_service.IndexCopy | None:
    prices = item.prices
    flows = _all_on_day_one(item)
    if not prices or prices.first_date > flows[0].on:
        return None
    return benchmark_service.IndexCopy(flows, prices)


def sip_lines(
    db: Session, user_id: int, since: date | None = None, until: date | None = None, kind: SipKind | None = None
) -> list[dict]:
    return _lines(_sips(db, user_id, kind), since, until)

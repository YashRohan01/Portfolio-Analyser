"""What the dashboard says about the portfolio as a whole: how it is spread, how risky it is, what lags behind."""

from collections import defaultdict
from datetime import timedelta
from decimal import Decimal

from sqlalchemy.orm import Session

from app.calculations import insights
from app.calculations.returns import xirr
from app.schemas.insights import HealthOut, HealthPart, InsightsOut, LaggingFund, MarketCapOut, OverlapOut, RiskOut
from app.schemas.portfolio import SliceOut
from app.services import benchmark_service, fund_portfolio_service, holding_service, portfolio_service
from app.services.benchmark_service import BENCHMARKS
from app.services.contracts import Position
from app.services.fund_portfolio_service import StoredPortfolio
from app.utils.dates import today

SHARES = ("Equity", "Foreign Equity")
SHOWN = 10
LONG_ENOUGH = timedelta(days=365)  # a fund is only compared with its index after a year
MIN_PARTS = 3  # a score from fewer parts would say little

# The index a fund is measured against, by words in its category. Later ones are the fallback.
INDEX_FOR = (("large & mid", "NIFTY500"), ("small", "SMALLCAP250"), ("mid cap", "MIDCAP150"), ("large cap", "NIFTY50"))


def get(db: Session, user_id: int) -> InsightsOut:
    positions = [item for item in portfolio_service.positions(db, user_id) if item.value > 0]
    funds = [item for item in positions if item.asset_type == holding_service.ASSET_TYPE]
    known = fund_portfolio_service.stored(db, [int(item.ref) for item in funds])
    held = [(item, known[int(item.ref)]) for item in funds if int(item.ref) in known]

    companies, sectors = _look_inside(held)
    market_cap = _market_cap(held)
    shared = _overlap(held)
    risk = _risk(positions)
    compared, lagging, keeping_up = _against_index(funds)
    effective = insights.effective_count(companies.values()) if companies else None
    result = InsightsOut(
        funds=len(funds),
        funds_known=len(held),
        month=min((stored.details.month for _, stored in held), default=None),
        company_count=len(companies),
        effective_companies=effective,
        companies=_slices(companies, SHOWN),
        sectors=_slices(sectors, SHOWN),
        market_cap=market_cap,
        overlap=shared,
        risk=risk,
        compared_funds=compared,
        lagging=lagging,
        health=None,
    )
    result.health = _health(positions, result, keeping_up)
    return result


def _shares_in(stored: StoredPortfolio) -> dict[str, float]:
    """Company (by ISIN) to its weight, from 0 to 1. Only shares, not bonds or cash."""
    weights: dict[str, float] = defaultdict(float)
    for item in stored.holdings:
        if item.asset in SHARES and item.weight > 0:
            weights[item.isin or item.name] += float(item.weight) / 100
    return weights


def _look_inside(held: list[tuple[Position, StoredPortfolio]]) -> tuple[dict[str, float], dict[str, float]]:
    """Rupees in each company and each industry, through all funds together."""
    names: dict[str, str] = {}
    companies: dict[str, float] = defaultdict(float)
    sectors: dict[str, float] = defaultdict(float)
    for position, stored in held:
        for item in stored.holdings:
            if item.asset in SHARES and item.weight > 0:
                rupees = float(position.value) * float(item.weight) / 100
                # Each fund house spells a company in its own way, so the first name is kept for all.
                name = names.setdefault(item.isin or item.name, item.name)
                companies[name] += rupees
                sectors[item.industry or "Not known"] += rupees
    return companies, sectors


def _slices(totals: dict[str, float], limit: int) -> list[SliceOut]:
    whole = sum(totals.values())
    largest = sorted(totals.items(), key=lambda pair: -pair[1])[:limit]
    return [SliceOut(name=name, value=Decimal(value), share=Decimal(value / whole)) for name, value in largest]


def _market_cap(held: list[tuple[Position, StoredPortfolio]]) -> MarketCapOut | None:
    totals: dict[str, float] = defaultdict(float)
    for position, stored in held:
        for size, percent in stored.details.market_cap.items():
            totals[size if size in ("large", "mid", "small") else "other"] += float(position.value) * percent
    whole = sum(totals.values())
    if whole <= 0:
        return None
    return MarketCapOut(**{size: totals[size] / whole for size in ("large", "mid", "small", "other")})


def _overlap(held: list[tuple[Position, StoredPortfolio]]) -> OverlapOut | None:
    by_scheme = {}
    names = {}
    for _, stored in held:
        shares = _shares_in(stored)
        if shares:  # two plans of one scheme are the same fund
            by_scheme.setdefault(stored.details.source_id, shares)
            names.setdefault(stored.details.source_id, stored.details.name)
    found = insights.highest_overlap(by_scheme)
    return OverlapOut(first=names[found[0]], second=names[found[1]], share=found[2]) if found else None


def _risk(positions: list[Position]) -> RiskOut | None:
    """From the last year of weekly results of the whole portfolio."""
    flows = [flow for item in positions for flow in item.flows]
    if not flows:
        return None
    first = min(flow.on for flow in flows)
    days = [today() - timedelta(weeks=week) for week in range(insights.WEEKS_A_YEAR, -1, -1)]
    days = [day for day in days if day >= first]
    values = [float(sum((item.snapshot_on(day).value for item in positions), Decimal(0))) for day in days]
    net = [0.0]
    for before, after in zip(days, days[1:], strict=False):
        net.append(float(sum((flow.amount for flow in flows if before < flow.on <= after), Decimal(0))))
    returns = insights.weekly_returns(values, net)
    volatility, fall = insights.yearly_volatility(returns), insights.deepest_fall(returns)
    if volatility is None or fall is None:
        return None
    return RiskOut(volatility=volatility, deepest_fall=fall, level=insights.risk_level(volatility))


def _index_for(category: str) -> str | None:
    """Actively run equity funds only. An index fund follows its index, so being a little behind says nothing."""
    text = category.lower()
    if "equity" not in text and "elss" not in text:
        return None
    return next((key for words, key in INDEX_FOR if words in text), "NIFTY500")


def _against_index(funds: list[Position]) -> tuple[int, list[LaggingFund], float | None]:
    """Funds held for a year or more, next to the same money in an index of similar companies.

    Returns how many were compared, those that earned less, and the share of money that kept up.
    """
    compared = 0
    lagging: list[LaggingFund] = []
    money = behind = Decimal(0)
    for item in funds:
        key = _index_for(item.groups["category"])
        if key is None or min(flow.on for flow in item.flows) > today() - LONG_ENOUGH:
            continue
        benchmark = BENCHMARKS[key]
        copy = benchmark_service.copy_into_index(benchmark, item.flows)
        if copy is None:
            continue
        spent = [(flow.on, -flow.amount) for flow in item.flows]
        own = xirr([*spent, (today(), item.value)])
        index = xirr([*spent, (today(), copy.value_on(today()))])
        if own is None or index is None:
            continue
        compared += 1
        money += item.value
        if own < index:
            behind += item.value
            lagging.append(
                LaggingFund(
                    ref=item.ref, name=item.name, yearly_return=own, benchmark=benchmark.name, benchmark_return=index
                )
            )
    lagging.sort(key=lambda fund: fund.yearly_return - fund.benchmark_return)
    return compared, lagging, float(1 - behind / money) if money else None


def _health(positions: list[Position], found: InsightsOut, keeping_up: float | None) -> HealthOut | None:
    """The average of up to five parts, each from 0 to 100. A rule of thumb, not advice."""
    parts = []
    total = sum((item.value for item in positions), Decimal(0))
    if total:
        largest = max(positions, key=lambda item: item.value)
        share = float(largest.value / total)
        parts.append(
            HealthPart(
                name="Not relying on one investment",
                score=insights.score_between(share, worst=0.8, best=0.25),
                detail=f"{share:.0%} is in {largest.name}",
            )
        )
    if found.effective_companies is not None:
        count = found.effective_companies
        parts.append(
            HealthPart(
                name="Spread across companies",
                score=insights.score_between(count, worst=5, best=40),
                detail=f"As well spread as {count:.0f} equally large companies",
            )
        )
    if found.sectors:
        top = found.sectors[0]
        parts.append(
            HealthPart(
                name="Spread across industries",
                score=insights.score_between(float(top.share), worst=0.6, best=0.2),
                detail=f"{top.share:.0%} is in {top.name}",
            )
        )
    if found.overlap is not None:
        parts.append(
            HealthPart(
                name="Little overlap",
                score=insights.score_between(found.overlap.share, worst=0.7, best=0.2),
                detail=f"{found.overlap.share:.0%} is the same in {found.overlap.first} and {found.overlap.second}",
            )
        )
    if keeping_up is not None:
        parts.append(
            HealthPart(
                name="Keeping up with the index",
                score=round(keeping_up * 100),
                detail=f"{keeping_up:.0%} of the money in funds held for a year or more",
            )
        )
    if len(parts) < MIN_PARTS:
        return None
    return HealthOut(score=round(sum(part.score for part in parts) / len(parts)), parts=parts)

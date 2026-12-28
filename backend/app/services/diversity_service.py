"""The diversity calculator: a score and a report on any mix of the user's investments and other mutual funds.

It states facts and never says what to buy or sell.
"""

from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass, replace
from decimal import Decimal
from typing import Literal

from sqlalchemy.orm import Session

from app.calculations import diversity
from app.calculations.insights import effective_count, score_between
from app.clients.fund_data_client import CREDIT, CREDIT_URL
from app.core.errors import InvalidRequest, NotFound
from app.schemas.diversity import (
    ComparedItem,
    DiversityCompanies,
    DiversityCompany,
    DiversityOut,
    Holder,
    PairItem,
    PairOut,
    ScorePart,
)
from app.schemas.pages import PAGE_SIZE, PageRequest, cut
from app.schemas.portfolio import SliceOut
from app.services import analysis_service, fund_portfolio_service, fund_service, holding_service, portfolio_service
from app.services.analysis_service import EQUITY, SIZES, Holding, Opened
from app.services.contracts import Position, Snapshot

Held = Literal["all", "shared", "single"]  # by any, by two or more, or by only one of the investments
Sort = Literal["amount", "overlap"]

PAIRS_SHOWN = 10
SLICES_SHOWN = 10
HOLDERS_SHOWN = 3


@dataclass(frozen=True)
class Limit:
    weight: float  # how much the part counts
    worst: float  # 0 points here or beyond
    best: float  # 100 points here or beyond


# Rules of thumb, until a qualified adviser has given the figures. Everything that decides the score is here.
LIMITS = {
    "companies": Limit(25, worst=5, best=40),  # as many equally large companies
    "overlap": Limit(25, worst=0.6, best=0.1),  # the average of all pairs
    "industries": Limit(20, worst=0.6, best=0.2),  # the largest one
    "kinds": Limit(20, worst=1.0, best=0.7),  # the largest one
    "sizes": Limit(10, worst=1.0, best=0.6),  # the largest one
}
GOOD_FROM = 60


@dataclass(frozen=True)
class Picked:
    own: str = "ALL"  # ALL, one asset type, or CHOSEN
    holdings: tuple[str, ...] = ()  # type:ref, for CHOSEN
    funds: tuple[str, ...] = ()  # scheme:rupees, also funds that aren't owned
    equally: bool = False  # the same amount in each, whatever they are worth


@dataclass(frozen=True)
class Item:
    key: str
    opened: Opened
    is_owned: bool
    shares: dict[str, Holding]
    weights: dict[str, float]  # each company's part of this investment

    @property
    def amount(self) -> Decimal:
        return self.opened.position.value


# ---------- What was chosen ----------


def _key(item: Position) -> str:
    return f"{item.asset_type}:{item.ref}"


def _owned(db: Session, user_id: int, picked: Picked) -> dict[str, Position]:
    owned = {_key(item): item for item in portfolio_service.positions(db, user_id) if item.value > 0}
    if picked.own == "ALL":
        return owned
    if picked.own != "CHOSEN":
        return {key: item for key, item in owned.items() if item.asset_type == picked.own}
    if missing := [key for key in picked.holdings if key not in owned]:
        raise NotFound(f"You don't have {'these investments' if len(missing) > 1 else 'this investment'}")
    return {key: owned[key] for key in dict.fromkeys(picked.holdings)}


def _added(db: Session, picked: Picked) -> dict[str, Position]:
    amounts: dict[int, Decimal] = defaultdict(Decimal)
    for text in picked.funds:
        code, _, amount = text.partition(":")
        amounts[int(code)] += Decimal(amount)
    if any(amount <= 0 for amount in amounts.values()):
        raise InvalidRequest("Enter an amount above ₹0 for each fund you add")
    funds = {code: fund_service.get(db, code) for code in amounts}
    added = {}
    for code, fund in funds.items():
        amount = amounts[code]
        position = Position(
            asset_type=holding_service.ASSET_TYPE,
            ref=str(code),
            name=fund.full_name,
            invested=amount,
            value=amount,
            realised=Decimal(0),
            flows=[],
            snapshot_on=lambda _, amount=amount: Snapshot(amount, amount),
            groups={"category": fund.category or "Not classified", "issuer": fund.fund_house or "Not known"},
        )
        added[_key(position)] = position
    if added:
        fund_portfolio_service.fetch_missing(db, list(funds))
    return added


def _with_amount(item: Position, amount: Decimal) -> Position:
    return replace(item, value=amount, invested=amount)


def _items(db: Session, user_id: int, picked: Picked) -> list[Item]:
    added = _added(db, picked)  # first, because it may have to fetch something
    owned = _owned(db, user_id, picked)
    chosen = dict(owned)
    for key, item in added.items():
        chosen[key] = _with_amount(item, item.value + owned[key].value) if key in owned else item
    if picked.equally and chosen:
        each = sum((item.value for item in chosen.values()), Decimal(0)) / len(chosen)
        chosen = {key: _with_amount(item, each) for key, item in chosen.items()}
    items = []
    for key, opened in zip(chosen, analysis_service.open_each(db, list(chosen.values())), strict=True):
        shares = {item.key: item for item in opened.holdings if item.kind == EQUITY} if opened.is_known else {}
        whole = opened.position.value
        weights = {company: float(item.value / whole) for company, item in shares.items()}
        items.append(Item(key, opened, key in owned, shares, weights))
    return sorted(items, key=lambda item: (-item.amount, item.opened.position.name))


# ---------- The report ----------


@dataclass(frozen=True)
class Company:
    first: Holding  # each fund house spells a company in its own way, so the first one names it
    amount: Decimal
    holders: list[Item]


def _by_company(items: list[Item]) -> dict[str, Company]:
    found: dict[str, Company] = {}
    for item in items:
        for key, holding in item.shares.items():
            before = found.get(key)
            found[key] = Company(
                before.first if before else holding,
                (before.amount if before else Decimal(0)) + holding.value,
                [*(before.holders if before else []), item],
            )
    return found


def _slices(amounts: Iterable[tuple[str | None, Decimal]], limit: int | None = SLICES_SHOWN) -> list[SliceOut]:
    """The largest parts. Whatever has no name isn't counted."""
    totals: dict[str, Decimal] = defaultdict(Decimal)
    for name, amount in amounts:
        if name:
            totals[name] += amount
    whole = sum(totals.values(), Decimal(0))
    largest = sorted(totals.items(), key=lambda pair: -pair[1])[:limit]
    return [SliceOut(name=name, value=value, share=value / whole) for name, value in largest if value > 0]


def get(db: Session, user_id: int, picked: Picked) -> DiversityOut:
    items = _items(db, user_id, picked)
    whole = sum((item.amount for item in items), Decimal(0))
    companies = _by_company(items)
    in_shares = sum((company.amount for company in companies.values()), Decimal(0))
    weights = [item.weights for item in items]
    held = diversity.times_held(weights)
    pairs = diversity.pairs(weights)
    shared = [company for company in companies.values() if len(company.holders) > 1]
    funds = [item.opened for item in items if item.opened.is_fund]
    result = DiversityOut(
        score=None,
        parts=[],
        amount=whole,
        items=[
            ComparedItem(
                key=item.key,
                name=item.opened.position.name,
                is_owned=item.is_owned,
                amount=item.amount,
                share=item.amount / whole,
                companies=len(item.weights),
                only_here=diversity.only_here(item.weights, held),
                is_known=item.opened.is_known,
            )
            for item in items[:PAGE_SIZE]
        ],
        item_count=len(items),
        funds=len(funds),
        funds_known=sum(fund.is_known for fund in funds),
        month=min((fund.month for fund in funds if fund.month), default=None),
        company_count=len(companies),
        shared_count=len(shared),
        shared_money=float(sum((company.amount for company in shared), Decimal(0)) / in_shares) if in_shares else None,
        effective_companies=effective_count(float(company.amount) for company in companies.values())
        if companies
        else None,
        average_overlap=diversity.average_overlap(pairs, [float(item.amount) for item in items]),
        pairs=[
            PairOut(
                first=_named(items[pair.first]),
                second=_named(items[pair.second]),
                share=pair.share,
                companies=pair.companies,
            )
            for pair in pairs[:PAIRS_SHOWN]
            if pair.share > 0
        ],
        pair_count=len(pairs),
        largest=_slices((company.first.name, company.amount) for company in companies.values()),
        kinds=_slices(((holding.kind, holding.value) for item in items for holding in item.opened.holdings), None),
        sizes=_slices(
            (
                (company.first.size if company.first.size != SIZES[-1] else None, company.amount)
                for company in companies.values()
            ),
            None,
        ),
        industries=_slices((company.first.detail, company.amount) for company in companies.values()),
        credit=CREDIT,
        credit_url=CREDIT_URL,
    )
    result.parts = _parts(result, float(in_shares / whole) if whole else 0.0)
    result.score = diversity.weighted_score([(part.score, part.counts_for) for part in result.parts])
    return result


def _named(item: Item) -> PairItem:
    return PairItem(key=item.key, name=item.opened.position.name)


SIZE_NAMES = {"Large": "large", "Mid": "mid-size", "Small": "small"}


def _parts(found: DiversityOut, in_shares: float) -> list[ScorePart]:
    """What the score is made of. The parts about shares count less when less of the money is in shares."""
    if not found.company_count:
        return []  # the kinds alone would say little
    parts: list[tuple[str, str, float, str, str]] = []
    if found.effective_companies is not None:
        limit, largest = LIMITS["companies"], found.largest[0]
        parts.append(
            (
                "companies",
                "Number of stocks",
                found.effective_companies,
                f"{_counted(found.company_count, 'stock', 'stocks')}. The largest is {largest.name}, "
                f"{largest.share:.0%} of your stocks.",
                "Many stocks help only if the money is spread over them. Yours are spread like "
                f"{found.effective_companies:.0f} stocks of equal size. {limit.best} or more gives 100 points, "
                f"{limit.worst} or fewer gives 0.",
            )
        )
    if found.average_overlap is not None:
        limit = LIMITS["overlap"]
        top = found.pairs[0] if found.pairs else None
        parts.append(
            (
                "overlap",
                "Overlap",
                found.average_overlap,
                f"{found.average_overlap:.0%} is the same on average. The highest is {top.share:.0%}."
                if top
                else "No stock is in two of them.",
                "How much of two funds is in the same stocks. If one has 8% in a bank and the other 5%, they overlap "
                "by 5%. This is the average of all pairs, where larger funds count more. "
                f"{limit.best:.0%} or less gives 100 points, {limit.worst:.0%} or more gives 0.",
            )
        )
    if found.industries:
        parts.append(
            _largest_part(
                "industries",
                "Industries",
                found.industries[0],
                f"{found.industries[0].share:.0%} of your stocks are in {found.industries[0].name}, the largest.",
                "Stocks of one industry often fall together. This looks at your largest industry.",
            )
        )
    if found.sizes:
        top_size = found.sizes[0]
        parts.append(
            _largest_part(
                "sizes",
                "Company size",
                top_size,
                f"{top_size.share:.0%} of your stocks are {SIZE_NAMES[top_size.name]} companies.",
                "Large, mid-size and small companies do well at different times. This looks at the group you have "
                "the most in.",
            )
        )
    top_kind = found.kinds[0]
    parts.append(
        _largest_part(
            "kinds",
            "Asset mix",
            top_kind,
            f"{top_kind.share:.0%} of your money is in {_in_words(top_kind.name)}.",
            "Stocks, deposits, bonds and gold rarely fall at the same time. This looks at the kind you have the "
            "most in.",
        )
    )
    counts = {key: LIMITS[key].weight * (1 if key == "kinds" else in_shares) for key, *_ in parts}
    whole = sum(counts.values())
    made = []
    for key, name, value, detail, how in parts:
        score = score_between(value, LIMITS[key].worst, LIMITS[key].best)
        made.append(
            ScorePart(
                key=key,
                name=name,
                score=score,
                counts_for=counts[key] / whole,
                detail=detail,
                how=how,
                is_good=score >= GOOD_FROM,
            )
        )
    return made


def _largest_part(key: str, name: str, top: SliceOut, detail: str, how: str) -> tuple[str, str, float, str, str]:
    limit = LIMITS[key]
    end = "All of it gives 0" if limit.worst >= 1 else f"{limit.worst:.0%} or more gives 0"
    return key, name, float(top.share), detail, f"{how} {limit.best:.0%} or less gives 100 points. {end}."


def _in_words(kind: str) -> str:
    return "stocks" if kind == EQUITY else kind[0].lower() + kind[1:]


def _counted(count: int, one: str, many: str) -> str:
    return f"{count:,} {one if count == 1 else many}"


# ---------- Company by company ----------


def companies(
    db: Session, user_id: int, picked: Picked, held: Held, sort: Sort, paging: PageRequest
) -> DiversityCompanies:
    items = _items(db, user_id, picked)
    whole = sum((item.amount for item in items), Decimal(0))
    overlap = diversity.overlap_by_company([item.weights for item in items], [float(item.amount) for item in items])
    found = [
        (key, company)
        for key, company in _by_company(items).items()
        if held == "all" or (len(company.holders) > 1) == (held == "shared")
    ]
    found.sort(key=lambda pair: (-pair[1].amount, pair[1].first.name))
    if sort == "overlap":
        found.sort(key=lambda pair: -overlap.get(pair[0], 0.0))
    page = cut(found, paging)
    return DiversityCompanies(
        total=page.total,
        items=[
            DiversityCompany(
                name=company.first.name,
                isin=company.first.isin,
                industry=company.first.detail,
                amount=company.amount,
                share=company.amount / whole,
                overlap=overlap.get(key, 0.0),
                holders=[
                    Holder(key=item.key, name=item.opened.position.name, weight=item.weights[key])
                    for item in sorted(company.holders, key=lambda item: -item.weights[key])[:HOLDERS_SHOWN]
                ],
                holder_count=len(company.holders),
            )
            for key, company in page.items
        ],
    )

"""What the user really owns: every fund is replaced by the shares, bonds and other things inside it."""

import re
from collections import defaultdict
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from decimal import Decimal

from sqlalchemy.orm import Session

from app.clients.fund_data_client import CREDIT, CREDIT_URL
from app.schemas.analysis import AnalysisOut, Group, InsideOut, InsidePage, OwnerFund, OwnerFunds, PartOut, Size
from app.schemas.pages import PageRequest, cut
from app.services import fund_portfolio_service, holding_service, investment_service, portfolio_service, stock_service
from app.services.contracts import Position
from app.services.fund_portfolio_service import Owners, StoredPortfolio
from app.services.investment_types import PROPERTY

EQUITY, DEBT, CASH = "Equity", "Debt", "Cash"
METALS = "Gold, silver and metals"
OTHER = "Other"
GOVERNMENT, COMPANIES, MONEY_MARKET = "Government bonds", "Company bonds", "Money market"

# What the source of the fund holdings calls each kind
KIND_OF_ASSET = {
    "Equity": EQUITY,
    "Foreign Equity": EQUITY,
    "Debt": DEBT,
    "Money Market": DEBT,
    "Cash": CASH,
    "Gold": METALS,
    "Silver": METALS,
    "REIT/InvIT": PROPERTY,
}
# Futures and options are bets on top of the money, not a part of it
NOT_MONEY = "Derivative"

# Deposits and provident funds are money lent at interest, so they count as debt
KIND_OF_GROUP = {
    "Bank deposits": DEBT,
    "Post office and certificates": DEBT,
    "Bonds": DEBT,
    "Retirement and long-term savings": DEBT,
    METALS: METALS,
    PROPERTY: PROPERTY,
    "Crypto": "Crypto",
}
KIND_OF_TYPE = {
    "SAVINGS_ACCOUNT": CASH,
    "NPS": "Pension fund (NPS)",  # its split between shares and bonds is not known
    "UNLISTED_SHARES": EQUITY,
    "STARTUP": EQUITY,
    "LOAN_GIVEN": DEBT,
    "P2P_LENDING": DEBT,
}
DEBT_OF_TYPE = {
    "GOVT_BOND": GOVERNMENT,
    "STATE_BOND": GOVERNMENT,
    "RBI_FLOATING": GOVERNMENT,
    "T_BILL": MONEY_MARKET,
    "LOAN_GIVEN": "Loans you gave",
    "P2P_LENDING": "Loans you gave",
}

STATE_PAPER = re.compile(r"\b(sovereign|goi|sdl|gilt|govt|government|t-?bill|treasury)\b", re.IGNORECASE)
INDEX_FUND = re.compile(r"index|\betfs?\b|bees\b", re.IGNORECASE)
INDEX_NAME = re.compile(
    r"\b((?:nifty|bse|s&p|sensex|crisil|msci|nasdaq|nyse|hang seng)\b.*?|nifty\d+.*?)"
    r"\s*(?:\s-|\(|\b(?:index|etf|exchange|fund|fof|bees|direct|regular|growth)\b|$)",
    re.IGNORECASE,
)
SIZES: tuple[Size, ...] = ("Large", "Mid", "Small", "Other")


@dataclass
class Holding:
    """One share, bond or other thing, added up over everything that contains it."""

    key: str
    name: str
    kind: str
    isin: str | None = None
    detail: str | None = None
    size: Size | None = None
    debt: str | None = None
    symbol: str | None = None
    value: Decimal = Decimal(0)
    invested: Decimal = Decimal(0)
    through: dict[int, Decimal] = field(default_factory=dict)  # stored portfolio to rupees
    direct: bool = False

    def add(self, value: Decimal, invested: Decimal) -> None:
        self.value += value
        self.invested += invested


class _Inside:
    """Collects holdings under their ISIN, because every fund house spells the names in its own way."""

    def __init__(self) -> None:
        self.found: dict[str, Holding] = {}

    def add(self, key: str, value: Decimal, invested: Decimal, **about) -> Holding:
        holding = self.found.get(key) or self.found.setdefault(key, Holding(key=key, **about))
        holding.add(value, invested)
        return holding


def _positions(db: Session, user_id: int) -> list[Position]:
    return [item for item in portfolio_service.positions(db, user_id) if item.value > 0]


def _portfolios(db: Session, positions: list[Position]) -> dict[int, StoredPortfolio]:
    """Which position is a fund or ETF with a stored list of holdings, by its place in the list."""
    codes = {
        place: int(item.ref) for place, item in enumerate(positions) if item.asset_type == holding_service.ASSET_TYPE
    }
    etfs = {place: item.name for place, item in enumerate(positions) if _is_etf(item)}
    by_code = fund_portfolio_service.stored(db, list(codes.values()))
    by_name = fund_portfolio_service.stored_by_name(db, list(etfs.values()))
    found = {place: by_code.get(code) for place, code in codes.items()}
    found |= {place: by_name.get(name) for place, name in etfs.items()}
    return {place: stored for place, stored in found.items() if stored is not None and stored.holdings}


def _is_etf(item: Position) -> bool:
    return item.asset_type == stock_service.ASSET_TYPE and item.groups.get("category") == stock_service.ETFS


class _Known:
    """What is stored about these investments, read once for all of them."""

    def __init__(self, db: Session, positions: list[Position]) -> None:
        self.portfolios = _portfolios(db, positions)
        shares = [item for item in positions if item.asset_type == stock_service.ASSET_TYPE and not _is_etf(item)]
        self.listed = fund_portfolio_service.companies_named(db, [item.name for item in shares])

    def add(self, inside: _Inside, place: int, item: Position) -> None:
        """Put one investment, or what is in it, with the others."""
        if place in self.portfolios:
            _add_fund(inside, item, self.portfolios[place])
        elif _is_fund(item):
            _add_unknown_fund(inside, item)
        elif item.asset_type == stock_service.ASSET_TYPE:
            company = self.listed.get(item.name)
            holding = inside.add(
                company.isin if company else item.ref,
                item.value,
                item.invested,
                name=item.name,
                kind=EQUITY,
                isin=company.isin if company else None,
                detail=company.industry if company else item.groups.get("category"),
                size=_size(company.cap if company else None),
            )
            holding.direct, holding.symbol = True, item.ref
        else:
            _add_investment(inside, item)


def _is_fund(item: Position) -> bool:
    return item.asset_type == holding_service.ASSET_TYPE or _is_etf(item)


def _look_inside(db: Session, positions: list[Position]) -> tuple[list[Holding], dict[int, StoredPortfolio]]:
    inside, known = _Inside(), _Known(db, positions)
    for place, item in enumerate(positions):
        known.add(inside, place, item)
    return sorted(inside.found.values(), key=lambda holding: (-holding.value, holding.name)), known.portfolios


@dataclass(frozen=True)
class Opened:
    """One investment with what is inside it."""

    position: Position
    holdings: list[Holding]
    is_fund: bool
    month: str | None  # of the list of holdings. Without one, a fund counts as a whole

    @property
    def is_known(self) -> bool:
        return not self.is_fund or self.month is not None


def open_each(db: Session, positions: list[Position]) -> list[Opened]:
    """What is inside each of these, kept apart, so that they can be compared."""
    known = _Known(db, positions)
    opened = []
    for place, item in enumerate(positions):
        inside = _Inside()
        known.add(inside, place, item)
        stored = known.portfolios.get(place)
        month = stored.details.month if stored else None
        opened.append(Opened(item, list(inside.found.values()), _is_fund(item), month))
    return opened


def _size(cap: str | None) -> Size:
    return cap if cap in SIZES else "Other"


def _company_name(name: str) -> str:
    """Without what a fund house puts around it: "EQ - ICICI Bank Ltd", "Tata Steel Ltd. (Covered Call) $$"."""
    return re.sub(r"^EQ\s*-\s*|(\s*\(covered call\))?[\s$£#*@^~]*$", "", name, flags=re.IGNORECASE)


def _add_fund(inside: _Inside, item: Position, stored: StoredPortfolio) -> None:
    """Divide the money in a fund like the fund divides its own. Weights that add up to more than 100 are scaled."""
    rows = [row for row in stored.holdings if row.asset != NOT_MONEY and row.weight > 0]
    listed = sum((row.weight for row in rows), Decimal(0))
    whole = max(listed, Decimal(100))
    for row in rows:
        kind = KIND_OF_ASSET.get(row.asset, OTHER)
        value = item.value * row.weight / whole
        holding = inside.add(
            CASH if kind == CASH else row.isin or f"{kind}: {row.name.lower()}",
            value,
            item.invested * row.weight / whole,
            name="Cash in funds" if kind == CASH else _company_name(row.name) if kind == EQUITY else row.name,
            kind=kind,
            isin=None if kind == CASH else row.isin,
            detail=None if kind == CASH else row.industry,
            size=_size(row.cap) if kind == EQUITY else None,
            debt=_debt_of(row.asset, f"{row.industry} {row.name}") if kind == DEBT else None,
        )
        holding.through[stored.details.id] = holding.through.get(stored.details.id, Decimal(0)) + value
    if listed < whole:
        rest = (whole - listed) / whole
        cash = inside.add(CASH, item.value * rest, item.invested * rest, name="Cash in funds", kind=CASH)
        cash.through[stored.details.id] = cash.through.get(stored.details.id, Decimal(0)) + item.value * rest


def _debt_of(asset: str, text: str) -> str:
    if asset == "Money Market":
        return MONEY_MARKET
    return GOVERNMENT if STATE_PAPER.search(text) else COMPANIES


def fund_kind(category: str, name: str) -> str:
    """What a fund or ETF mostly holds, going by how it is called."""
    text = f"{category} {name}".lower()
    if "gold" in text or "silver" in text:
        return METALS
    if re.search(r"debt|liquid|gilt|bond|overnight|money market|income|\bdeposit", text):
        return DEBT
    if re.search(r"equity|index|etf|elss|nifty|sensex", text):
        return EQUITY
    return OTHER


def kind_of(item: Position) -> str:
    """What an investment counts as when it isn't looked into."""
    if item.asset_type == investment_service.ASSET_TYPE:
        return KIND_OF_TYPE.get(item.groups["type"]) or KIND_OF_GROUP.get(item.groups["asset_type"], OTHER)
    if item.asset_type == stock_service.ASSET_TYPE and not _is_etf(item):
        return EQUITY
    return fund_kind(item.groups.get("category", ""), item.name)


def _add_unknown_fund(inside: _Inside, item: Position) -> None:
    """The holdings aren't stored yet, so the kind of fund has to do."""
    kind = kind_of(item)
    inside.add(
        f"{item.asset_type}:{item.ref}",
        item.value,
        item.invested,
        name=item.name,
        kind=kind,
        detail="Its holdings are not known yet",
        size="Other" if kind == EQUITY else None,
        debt="Funds not looked into yet" if kind == DEBT else None,
    )


def _add_investment(inside: _Inside, item: Position) -> None:
    group, key = item.groups["asset_type"], item.groups["type"]
    kind = kind_of(item)
    holding = inside.add(
        f"{investment_service.ASSET_TYPE}:{item.ref}",
        item.value,
        item.invested,
        name=item.name,
        kind=kind,
        detail=item.groups["category"],
        size="Other" if kind == EQUITY else None,
        debt=DEBT_OF_TYPE.get(key, COMPANIES if group == "Bonds" else group) if kind == DEBT else None,
    )
    holding.direct = True


# ---------- Reading ----------


def _parts[Item](
    items: Iterable[Item], name_of: Callable[[Item], str | None], order: tuple[str, ...] = ()
) -> list[PartOut]:
    totals: dict[str, list] = defaultdict(lambda: [Decimal(0), Decimal(0), 0])
    for item in items:
        name = name_of(item)
        if name is not None:
            total = totals[name]
            total[0] += item.value
            total[1] += item.invested
            total[2] += 1
    parts = [PartOut(name=name, value=total[0], invested=total[1], count=total[2]) for name, total in totals.items()]
    if order:
        return sorted(parts, key=lambda part: order.index(part.name))
    return sorted(parts, key=lambda part: -part.value)


def _instrument(item: Position) -> str:
    if item.asset_type == holding_service.ASSET_TYPE:
        return "Mutual funds"
    if item.asset_type == stock_service.ASSET_TYPE:
        return "ETFs" if _is_etf(item) else "Stocks"
    return item.groups["category"]


def index_of(name: str) -> str:
    """The index in the name of a fund: "UTI Nifty 50 Index Fund - Direct Plan" follows "Nifty 50"."""
    found = INDEX_NAME.search(name)
    if not found or not found[1].strip():
        return "Another index"
    words = re.sub(r"(?i)^nifty\s*(?=\d)", "Nifty ", found[1].strip())
    return re.sub(r"(?i)^(nifty|sensex)", lambda match: match[0].capitalize(), words)


def _index(item: Position) -> str | None:
    text = f"{item.groups.get('category', '')} {item.name}"
    if not _is_fund(item) or not INDEX_FUND.search(text) or re.search(r"gold|silver", text, re.IGNORECASE):
        return None
    return index_of(item.name)


def get(db: Session, user_id: int) -> AnalysisOut:
    return look_through(db, _positions(db, user_id))


def look_through(db: Session, positions: list[Position]) -> AnalysisOut:
    """What these investments are really in. They all have to be worth something."""
    holdings, portfolios = _look_inside(db, positions)
    return AnalysisOut(
        value=sum((item.value for item in positions), Decimal(0)),
        invested=sum((item.invested for item in positions), Decimal(0)),
        kinds=_parts(holdings, lambda item: item.kind),
        instruments=_parts(positions, _instrument),
        sizes=_parts(holdings, lambda item: item.size, SIZES),
        debt=_parts(holdings, lambda item: item.debt),
        indexes=_parts(positions, _index),
        funds=sum(_is_fund(item) for item in positions),
        funds_known=len(portfolios),
        month=min((stored.details.month for stored in portfolios.values()), default=None),
        credit=CREDIT,
        credit_url=CREDIT_URL,
    )


def _group_of(holding: Holding) -> Group:
    return "equity" if holding.kind == EQUITY else "debt" if holding.kind == DEBT else "other"


def inside(
    db: Session, user_id: int, paging: PageRequest, group: Group, text: str = "", size: Size | None = None
) -> InsidePage:
    """Every single share, bond or other thing the user owns, largest first."""
    positions = _positions(db, user_id)
    whole = sum((item.value for item in positions), Decimal(0))
    everything = [item for item in _look_inside(db, positions)[0] if _group_of(item) == group]
    words = text.lower().split()
    found = [
        item
        for item in everything
        if (size is None or item.size == size)
        and all(word in f"{item.name} {item.detail or ''}".lower() for word in words)
    ]
    page = cut(found, paging)
    return InsidePage(
        total=page.total,
        held=len(everything),
        items=[
            InsideOut(
                name=item.name,
                isin=item.isin,
                symbol=item.symbol,
                detail=item.detail,
                size=item.size,
                value=item.value,
                invested=item.invested,
                share=item.value / whole,
                funds=len(item.through),
                direct=item.direct,
            )
            for item in page.items
        ],
    )


def owners(db: Session, user_id: int, isin: str, paging: PageRequest) -> OwnerFunds:
    """Every known fund that holds this share or bond, highest percentage first, with the user's own marked."""
    holdings, _ = _look_inside(db, _positions(db, user_id))
    through = next((item.through for item in holdings if item.isin == isin), {})
    found = fund_portfolio_service.owners(db, [isin], paging)
    mine = fund_portfolio_service.owners(db, [isin], PageRequest(), only=list(through)) if through else None
    return OwnerFunds(
        **found.page.model_dump(exclude={"items"}), items=_marked(found, through), mine=_marked(mine, through)
    )


def _marked(found: Owners | None, through: dict[int, Decimal]) -> list[OwnerFund]:
    if found is None:
        return []
    return [
        OwnerFund(**fund.model_dump(), yours=through.get(portfolio_id))
        for portfolio_id, fund in zip(found.portfolio_ids, found.page.items, strict=True)
    ]

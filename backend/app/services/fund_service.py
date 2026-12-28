"""Searching the fund list in our own database, and naming funds that AMFI lists under one name."""

import re
from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.calculations.fund_plans import missing_variants
from app.clients import amfi_client
from app.core.errors import NotFound
from app.models import Mutual_Funds
from app.schemas.mutual_funds import FundHouse
from app.schemas.pages import Page, PageRequest, cut

# Enough to hold every plan of every scheme that a useful search can match
CANDIDATES = 800
STALE_AFTER = timedelta(days=30)

# Words that say which plan a row is, not which scheme
PLAN_WORDS = {"direct", "regular", "plan", "growth", "option", "idcw", "payout", "reinvestment", "dividend", "bonus"}
HOUSE_WORDS = {"mutual", "fund", "funds", "amc", "mf"}
FILLER = {"fund", "scheme", "the", "of", "an", "a"}


def _escape_like(text: str) -> str:
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def words_of(name: str) -> list[str]:
    """Lower case words, with "mid cap" and "mid-cap" written as "midcap"."""
    text = re.sub(r"\b(large|mid|small|multi|flexi|micro)[\s-]+cap\b", r"\1cap", name.lower())
    return re.findall(r"[a-z0-9%]+", text)


def scheme_words(name: str) -> list[str]:
    """The name without its plan and option, to tell which funds are the same scheme."""
    return [word for word in words_of(name) if word not in PLAN_WORDS]


def is_direct(fund: Mutual_Funds) -> bool:
    return "direct" in words_of(fund.full_name)


def is_growth(fund: Mutual_Funds) -> bool:
    return "growth" in words_of(fund.full_name)


def _closeness(fund: Mutual_Funds, wanted: list[str], newest) -> tuple:
    """Smaller sorts first. The best match has the fewest words that nobody asked for."""
    name = fund.full_name
    words = words_of(name)
    scheme = scheme_words(name)
    whole = sum(word in words for word in wanted)
    starts = sum(any(word.startswith(part) for word in words) for part in wanted)
    extra = sum(word not in FILLER and not any(word.startswith(part) for part in wanted) for word in scheme)
    is_old = fund.latest_nav_date is None or newest is None or newest - fund.latest_nav_date > STALE_AFTER
    return (
        is_old,
        -starts,
        extra,
        -whole,
        " ".join(scheme),
        "direct" not in words,
        "growth" not in words,
        name,
        fund.scheme_code,
    )


def _by_name(fund: Mutual_Funds, newest) -> tuple:
    """For everything one fund house offers: from A to Z, the plan most people compare first."""
    words = words_of(fund.full_name)
    is_old = fund.latest_nav_date is None or newest is None or newest - fund.latest_nav_date > STALE_AFTER
    scheme = " ".join(scheme_words(fund.full_name))
    return is_old, scheme, "direct" not in words, "growth" not in words, fund.full_name, fund.scheme_code


def houses(db: Session, query: str, limit: int = 3) -> list[FundHouse]:
    """Fund houses that the words so far can still mean. One word too many, such as "small", means a fund."""
    wanted = [word for word in words_of(query) if word not in HOUSE_WORDS]
    if not wanted:
        return []
    counts = db.execute(
        select(Mutual_Funds.fund_house, func.count())
        .where(Mutual_Funds.latest_nav.is_not(None), Mutual_Funds.fund_house.is_not(None))
        .group_by(Mutual_Funds.fund_house)
    )
    found = [
        FundHouse(name=name, count=count)
        for name, count in counts
        if words_of(name)[0].startswith(wanted[0])
        and all(any(word.startswith(part) for word in words_of(name)) for part in wanted)
    ]
    return sorted(found, key=lambda house: -house.count)[:limit]


def search(
    db: Session, query: str, paging: PageRequest, include_inactive: bool = False, house: str | None = None
) -> Page:
    """Find funds whose name contains every word of the query, in any order, closest match first.

    Funds without a NAV are closed or merged, so they are left out unless asked for. With a fund house and no
    query it is everything they offer.
    """
    if not query.split() and not house:
        return Page(total=0, items=[])
    wanted = words_of(query)
    # Compared without spaces and hyphens, so "midcap" also finds "Mid Cap"
    name = func.concat(Mutual_Funds.scheme_name, Mutual_Funds.variant)
    packed = func.replace(func.replace(name, " ", ""), "-", "")
    statement = select(Mutual_Funds)
    for word in " ".join(wanted).split() if _is_plain(query) else query.split():
        statement = statement.where(packed.ilike(f"%{_escape_like(word)}%"))
    if not include_inactive:
        statement = statement.where(Mutual_Funds.latest_nav.is_not(None))
    if house:
        statement = statement.where(Mutual_Funds.fund_house == house)
    if wanted:
        statement = statement.order_by(func.length(name), Mutual_Funds.scheme_code).limit(CANDIDATES)
    funds = db.scalars(statement).all()
    newest = max((fund.latest_nav_date for fund in funds if fund.latest_nav_date), default=None)
    if not wanted:
        return cut(sorted(funds, key=lambda fund: _by_name(fund, newest)), paging)
    return cut(sorted(funds, key=lambda fund: _closeness(fund, wanted, newest)), paging)


def _is_plain(query: str) -> bool:
    return re.fullmatch(r"[\w\s-]*", query) is not None and "_" not in query


def get(db: Session, scheme_code: int) -> Mutual_Funds:
    fund = db.get(Mutual_Funds, scheme_code)
    if fund is None:
        raise NotFound(f"No mutual fund has the scheme code {scheme_code}")
    return fund


def name_plans(db: Session) -> int:
    """Fill in the plan and option of funds that AMFI lists without them. Returns how many changed."""
    variants = missing_variants(amfi_client.fetch_funds())
    changed = 0
    for fund in db.scalars(select(Mutual_Funds).where(Mutual_Funds.scheme_code.in_(variants))):
        named = re.search(r"\b(direct|regular)\b", fund.scheme_name or "", re.IGNORECASE)
        if not named and fund.variant != variants[fund.scheme_code]:
            fund.variant = variants[fund.scheme_code]
            changed += 1
    db.commit()
    return changed

"""The page of a mutual fund, whether the user holds it or not."""

from datetime import date
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Mutual_Funds
from app.schemas.market import FundDetail, FundFacts, PriceHistory, RelatedFund, WhatIfOut
from app.schemas.mutual_funds import FundOut
from app.schemas.pages import Page, PageRequest, cut
from app.services import fund_facts_service, fund_service, market_service, nav_service
from app.services.benchmark_service import index_for
from app.utils.dates import today


def detail(db: Session, scheme_code: int) -> FundDetail:
    fund = fund_service.get(db, scheme_code)
    prices = nav_service.refresh(scheme_code, today())
    return FundDetail(
        fund=FundOut.model_validate(fund), **market_service.figures(prices, index_for(fund.category or ""))
    )


def prices(db: Session, scheme_code: int, since: date | None, until: date | None) -> PriceHistory:
    fund_service.get(db, scheme_code)
    return market_service.price_history(nav_service.history(scheme_code), since, until)


def what_if(db: Session, scheme_code: int, amount: Decimal, years: int, monthly: bool) -> WhatIfOut:
    fund_service.get(db, scheme_code)
    return market_service.what_if(nav_service.history(scheme_code), amount, years, monthly)


def facts(db: Session, scheme_code: int) -> FundFacts:
    fund = fund_service.get(db, scheme_code)
    return fund_facts_service.get([fund])[scheme_code]


def other_plans(db: Session, scheme_code: int, paging: PageRequest) -> Page[RelatedFund]:
    """The same scheme as direct, regular, growth or income."""
    fund = fund_service.get(db, scheme_code)
    scheme = fund_service.scheme_words(fund.full_name)
    same = [
        other
        for other in _open_funds(db, Mutual_Funds.fund_house == fund.fund_house)
        if other.scheme_code != scheme_code and fund_service.scheme_words(other.full_name) == scheme
    ]
    return _related(sorted(same, key=lambda other: other.full_name), paging)


def similar(db: Session, scheme_code: int, paging: PageRequest) -> Page[RelatedFund]:
    """Other schemes of the same category in the same kind of plan, the largest first."""
    fund = fund_service.get(db, scheme_code)
    if not fund.category:
        return Page(total=0, items=[])
    direct, scheme = fund_service.is_direct(fund), tuple(fund_service.scheme_words(fund.full_name))
    found: dict[tuple[str, ...], Mutual_Funds] = {}
    for other in _open_funds(db, Mutual_Funds.category == fund.category):
        words = tuple(fund_service.scheme_words(other.full_name))
        if words != scheme and fund_service.is_direct(other) == direct and fund_service.is_growth(other):
            found.setdefault(words, other)
    return _related(list(found.values()), paging, by_size=True)


def _open_funds(db: Session, condition) -> list[Mutual_Funds]:
    funds = db.scalars(
        select(Mutual_Funds).where(condition, Mutual_Funds.latest_nav.is_not(None)).order_by(Mutual_Funds.scheme_code)
    ).all()
    newest = max((fund.latest_nav_date for fund in funds if fund.latest_nav_date), default=None)
    return [
        fund for fund in funds if fund.latest_nav_date and newest - fund.latest_nav_date <= fund_service.STALE_AFTER
    ]


def _related(funds: list[Mutual_Funds], paging: PageRequest, by_size: bool = False) -> Page[RelatedFund]:
    known = fund_facts_service.get(funds)
    rows = [
        RelatedFund(
            scheme_code=fund.scheme_code,
            scheme_name=fund.full_name,
            latest_nav=fund.latest_nav,
            size_crore=known[fund.scheme_code].size_crore,
            expense_ratio=known[fund.scheme_code].expense_ratio,
        )
        for fund in funds
    ]
    if by_size:
        rows.sort(key=lambda row: (-(row.size_crore or 0), row.scheme_name))
    return cut(rows, paging)

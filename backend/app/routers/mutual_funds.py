from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.core.errors import InvalidRequest
from app.dependencies import DbSession, get_current_user
from app.schemas.market import FundDetail, FundFacts, PriceHistory, RelatedFund, WhatIfAmount, WhatIfOut, WhatIfYears
from app.schemas.mutual_funds import FundHoldingRow, FundHouse, FundOut, FundPage, FundPortfolioOut
from app.schemas.pages import Page, Paging
from app.services import fund_detail_service, fund_portfolio_service, fund_service

router = APIRouter(prefix="/mf", tags=["Mutual Funds"], dependencies=[Depends(get_current_user)])


@router.get("/search", response_model=FundPage)
def search_funds(
    db: DbSession,
    paging: Paging,
    q: Annotated[str | None, Query(min_length=2, max_length=100)] = None,
    house: Annotated[str | None, Query(max_length=100)] = None,
    include_inactive: bool = False,
):
    """By words from the name, within one fund house, or everything of that house."""
    if q is None and house is None:
        raise InvalidRequest("Type a few letters, or pick a fund house")
    return fund_service.search(db, q or "", paging, include_inactive, house)


@router.get("/houses", response_model=list[FundHouse])
def search_houses(db: DbSession, q: Annotated[str, Query(min_length=2, max_length=100)]):
    return fund_service.houses(db, q)


@router.get("/{scheme_code}", response_model=FundOut)
def get_fund(scheme_code: int, db: DbSession):
    return fund_service.get(db, scheme_code)


@router.get("/{scheme_code}/details", response_model=FundDetail)
def get_fund_details(scheme_code: int, db: DbSession):
    """The latest NAV, returns over the usual periods and how risky the fund was."""
    return fund_detail_service.detail(db, scheme_code)


@router.get("/{scheme_code}/prices", response_model=PriceHistory)
def get_fund_prices(scheme_code: int, db: DbSession, since: date | None = None, until: date | None = None):
    """NAVs for a graph."""
    return fund_detail_service.prices(db, scheme_code, since, until)


@router.get("/{scheme_code}/what-if", response_model=WhatIfOut)
def get_fund_what_if(
    scheme_code: int, db: DbSession, amount: WhatIfAmount, years: WhatIfYears = 3, monthly: bool = True
):
    """What an amount invested in the past would be worth now."""
    return fund_detail_service.what_if(db, scheme_code, amount, years, monthly)


@router.get("/{scheme_code}/facts", response_model=FundFacts)
def get_fund_facts(scheme_code: int, db: DbSession):
    """Size, expense ratio, smallest amount and launch date."""
    return fund_detail_service.facts(db, scheme_code)


@router.get("/{scheme_code}/portfolio", response_model=FundPortfolioOut)
def get_fund_portfolio(scheme_code: int, db: DbSession):
    """How a fund is spread, from its newest monthly disclosure."""
    return fund_portfolio_service.get(db, scheme_code)


@router.get("/{scheme_code}/holdings", response_model=Page[FundHoldingRow])
def list_fund_holdings(scheme_code: int, db: DbSession, paging: Paging):
    """The shares, bonds and other things inside a fund."""
    return fund_portfolio_service.holdings(db, scheme_code, paging)


@router.get("/{scheme_code}/plans", response_model=Page[RelatedFund])
def list_other_plans(scheme_code: int, db: DbSession, paging: Paging):
    return fund_detail_service.other_plans(db, scheme_code, paging)


@router.get("/{scheme_code}/similar", response_model=Page[RelatedFund])
def list_similar_funds(scheme_code: int, db: DbSession, paging: Paging):
    return fund_detail_service.similar(db, scheme_code, paging)

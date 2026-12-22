from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.dependencies import DbSession, get_current_user
from app.schemas.mutual_funds import FundOut, FundPortfolioOut
from app.services import fund_portfolio_service, fund_service

router = APIRouter(prefix="/mf", tags=["Mutual Funds"], dependencies=[Depends(get_current_user)])


@router.get("/search", response_model=list[FundOut])
def search_funds(
    db: DbSession,
    q: Annotated[str, Query(min_length=2, max_length=100)],
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    include_inactive: bool = False,
):
    return fund_service.search(db, q, limit, include_inactive)


@router.get("/{scheme_code}", response_model=FundOut)
def get_fund(scheme_code: int, db: DbSession):
    return fund_service.get(db, scheme_code)


@router.get("/{scheme_code}/portfolio", response_model=FundPortfolioOut)
def get_fund_portfolio(scheme_code: int, db: DbSession):
    """The shares, bonds and other things inside a fund, from its newest monthly disclosure."""
    return fund_portfolio_service.get(db, scheme_code)

from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Query

from app.dependencies import CurrentUser, DbSession
from app.schemas.holdings import FundHoldingOut
from app.schemas.insights import InsightsOut
from app.schemas.portfolio import AllocationOut, BenchmarkInfo, HoldingLine, HoldingOut, SummaryOut, TimelineOut
from app.schemas.stocks import StockHoldingOut, Symbol
from app.services import holding_service, insight_service, portfolio_service, stock_service
from app.services.benchmark_service import BENCHMARKS

router = APIRouter(prefix="/portfolio", tags=["Portfolio"])


@router.get("/summary", response_model=SummaryOut)
def get_summary(user: CurrentUser, db: DbSession, asset_type: str | None = None):
    return portfolio_service.summary(db, user.id, asset_type)


@router.get("/holdings", response_model=list[HoldingOut])
def get_holdings(user: CurrentUser, db: DbSession, asset_type: str | None = None):
    return portfolio_service.holdings(db, user.id, asset_type)


@router.get("/mutual-funds/{scheme_code}", response_model=FundHoldingOut)
def get_fund_holding(scheme_code: int, user: CurrentUser, db: DbSession):
    """Every purchase still held, and every sale matched to the purchases it came from."""
    return holding_service.detail(db, user.id, scheme_code)


@router.get("/stocks/{symbol}", response_model=StockHoldingOut)
def get_stock_holding(symbol: Symbol, user: CurrentUser, db: DbSession):
    """The same detail for a stock or ETF, plus its dividends and splits."""
    return stock_service.detail(db, user.id, symbol)


@router.get("/allocation", response_model=AllocationOut)
def get_allocation(
    user: CurrentUser, db: DbSession, group: Literal["asset_type", "category", "issuer", "holding"] = "category"
):
    return portfolio_service.allocation(db, user.id, group)


@router.get("/insights", response_model=InsightsOut)
def get_insights(user: CurrentUser, db: DbSession):
    """How the portfolio is spread, how risky it is and which funds lag behind their index."""
    return insight_service.get(db, user.id)


@router.get("/benchmarks", response_model=list[BenchmarkInfo])
def list_benchmarks(user: CurrentUser):
    return [BenchmarkInfo(key=item.key, name=item.name) for item in BENCHMARKS.values()]


@router.get("/timeline", response_model=TimelineOut)
def get_timeline(
    user: CurrentUser,
    db: DbSession,
    asset_type: str | None = None,
    ref: str | None = None,
    benchmark: Annotated[list[str] | None, Query()] = None,
    since: date | None = None,
    until: date | None = None,
):
    return portfolio_service.timeline(db, user.id, asset_type, ref, benchmark, since, until)


@router.get("/timeline/by-holding", response_model=list[HoldingLine])
def get_timeline_by_holding(
    user: CurrentUser,
    db: DbSession,
    asset_type: str | None = None,
    since: date | None = None,
    until: date | None = None,
):
    return portfolio_service.timeline_by_holding(db, user.id, asset_type, since, until)


@router.get("/sips/timeline", response_model=TimelineOut)
def get_sip_timeline(
    user: CurrentUser,
    db: DbSession,
    sip_id: int | None = None,
    benchmark: Annotated[list[str] | None, Query()] = None,
    since: date | None = None,
    until: date | None = None,
):
    """One SIP, or all SIPs together."""
    return portfolio_service.sip_timeline(db, user.id, sip_id, benchmark, since, until)


@router.get("/sips/timeline/by-holding", response_model=list[HoldingLine])
def get_sip_timeline_by_holding(user: CurrentUser, db: DbSession, since: date | None = None, until: date | None = None):
    return portfolio_service.sip_lines(db, user.id, since, until)

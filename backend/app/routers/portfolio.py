from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Path, Query
from pydantic import Field

from app.dependencies import Choice, CurrentUser, DbSession
from app.routers.public_ids import PublicIdRoute
from app.schemas.analysis import AnalysisOut, Group, InsidePage, OwnerFunds, Size
from app.schemas.diversity import DiversityCompanies, DiversityOut
from app.schemas.fund_analysis import FundAnalysisOut, FundCostsOut
from app.schemas.holdings import FundHoldingTotals, HoldingContents, OpenLotOut, SaleOut
from app.schemas.ids import SipId
from app.schemas.insights import InsightsOut
from app.schemas.pages import Page, Paging, cut
from app.schemas.portfolio import (
    AllocationOut,
    BenchmarkInfo,
    ComparedHolding,
    HoldingLine,
    HoldingPage,
    SummaryOut,
    TimelineOut,
    UpcomingPage,
)
from app.schemas.sips import SipKind
from app.schemas.stocks import DividendOut, StockHoldingTotals, Symbol
from app.services import (
    analysis_service,
    diversity_service,
    fund_analysis_service,
    holding_removal_service,
    holding_service,
    insight_service,
    portfolio_service,
    stock_service,
)
from app.services.benchmark_service import BENCHMARKS
from app.services.diversity_service import Held, Picked, Sort
from app.services.lots import sales_page

router = APIRouter(prefix="/portfolio", tags=["Portfolio"], route_class=PublicIdRoute)


@router.get("/summary", response_model=SummaryOut)
def get_summary(user: CurrentUser, db: DbSession, asset_type: str | None = None):
    return portfolio_service.summary(db, user.id, asset_type)


@router.get("/holdings", response_model=HoldingPage)
def list_holdings(
    user: CurrentUser,
    db: DbSession,
    paging: Paging,
    chosen: Choice,
    asset_type: str | None = None,
    q: Annotated[str, Query(max_length=100)] = "",
    category: str | None = None,
    sort: Literal["name", "invested", "value", "total_gain", "yearly_return", "share"] = "value",
    ascending: bool = False,
):
    return portfolio_service.holdings_page(db, user.id, paging, asset_type, q, category, sort, ascending, chosen)


@router.get("/upcoming", response_model=UpcomingPage)
def list_upcoming(user: CurrentUser, db: DbSession, paging: Paging):
    """SIP purchases, instalments, interest and maturities, nearest first."""
    return portfolio_service.upcoming(db, user.id, paging)


@router.get("/mutual-funds/{scheme_code}", response_model=FundHoldingTotals)
def get_fund_holding(scheme_code: int, user: CurrentUser, db: DbSession):
    return holding_service.detail(db, user.id, scheme_code)


@router.delete("/mutual-funds/{scheme_code}", status_code=204)
def delete_fund_holding(scheme_code: int, user: CurrentUser, db: DbSession):
    """Every purchase and sale of it, and its SIPs."""
    holding_removal_service.remove_fund(db, user.id, scheme_code)


@router.get("/mutual-funds/{scheme_code}/contents", response_model=HoldingContents)
def get_fund_contents(scheme_code: int, user: CurrentUser, db: DbSession):
    """What deleting it would take along."""
    return holding_removal_service.fund_contents(db, user.id, scheme_code)


@router.get("/mutual-funds/{scheme_code}/lots", response_model=Page[OpenLotOut])
def list_fund_lots(scheme_code: int, user: CurrentUser, db: DbSession, paging: Paging):
    """Every purchase that is still held."""
    return cut(holding_service.detail(db, user.id, scheme_code).open_lots, paging)


@router.get("/mutual-funds/{scheme_code}/sales", response_model=Page[SaleOut])
def list_fund_sales(scheme_code: int, user: CurrentUser, db: DbSession, paging: Paging):
    """Every sale, matched to the purchases it came from."""
    return sales_page(holding_service.detail(db, user.id, scheme_code).sales, paging)


@router.get("/stocks/{symbol}", response_model=StockHoldingTotals)
def get_stock_holding(symbol: Symbol, user: CurrentUser, db: DbSession):
    return stock_service.detail(db, user.id, symbol)


@router.delete("/stocks/{symbol}", status_code=204)
def delete_stock_holding(symbol: Symbol, user: CurrentUser, db: DbSession):
    """Every purchase and sale of it, and its SIPs."""
    holding_removal_service.remove_stock(db, user.id, symbol)


@router.get("/stocks/{symbol}/contents", response_model=HoldingContents)
def get_stock_contents(symbol: Symbol, user: CurrentUser, db: DbSession):
    """What deleting it would take along."""
    return holding_removal_service.stock_contents(db, user.id, symbol)


@router.get("/stocks/{symbol}/lots", response_model=Page[OpenLotOut])
def list_stock_lots(symbol: Symbol, user: CurrentUser, db: DbSession, paging: Paging):
    return cut(stock_service.detail(db, user.id, symbol).open_lots, paging)


@router.get("/stocks/{symbol}/sales", response_model=Page[SaleOut])
def list_stock_sales(symbol: Symbol, user: CurrentUser, db: DbSession, paging: Paging):
    return sales_page(stock_service.detail(db, user.id, symbol).sales, paging)


@router.get("/stocks/{symbol}/dividends", response_model=Page[DividendOut])
def list_stock_dividends(symbol: Symbol, user: CurrentUser, db: DbSession, paging: Paging):
    """Dividends on the shares that were held, before tax."""
    return cut(stock_service.detail(db, user.id, symbol).dividends, paging)


@router.get("/allocation", response_model=AllocationOut)
def get_allocation(user: CurrentUser, db: DbSession, chosen: Choice, asset_type: str | None = None):
    """The current value by type, category, company and holding."""
    return portfolio_service.allocation(db, user.id, asset_type, chosen)


@router.get("/analysis", response_model=AnalysisOut)
def get_analysis(user: CurrentUser, db: DbSession):
    """What the user really owns, looking through the funds."""
    return analysis_service.get(db, user.id)


@router.get("/analysis/inside", response_model=InsidePage)
def list_inside(
    user: CurrentUser,
    db: DbSession,
    paging: Paging,
    group: Group = "equity",
    q: Annotated[str, Query(max_length=100)] = "",
    size: Size | None = None,
):
    """Every share, bond or other thing the user owns, directly or through funds."""
    return analysis_service.inside(db, user.id, paging, group, q, size)


@router.get("/analysis/inside/{isin}/funds", response_model=OwnerFunds)
def list_owners(isin: Annotated[str, Path(max_length=20)], user: CurrentUser, db: DbSession, paging: Paging):
    """The mutual funds that hold it, highest percentage first."""
    return analysis_service.owners(db, user.id, isin, paging)


def _picked(
    own: Literal["ALL", "MUTUAL_FUND", "STOCK", "CHOSEN"] = "ALL",
    holding: Annotated[list[Annotated[str, Field(max_length=100)]] | None, Query(max_length=100)] = None,
    fund: Annotated[
        list[Annotated[str, Field(pattern=r"^\d{1,9}:\d{1,12}(\.\d{1,2})?$")]] | None, Query(max_length=10)
    ] = None,
    equally: bool = False,
) -> Picked:
    """`holding` is type:ref of something owned, for own=CHOSEN. `fund` is scheme:rupees of any fund to add to it."""
    return Picked(own, tuple(holding or ()), tuple(fund or ()), equally)


ToCompare = Annotated[Picked, Depends(_picked)]


@router.get("/diversity", response_model=DiversityOut)
def get_diversity(user: CurrentUser, db: DbSession, picked: ToCompare):
    """How well the chosen things spread the money, with a score and what it is made of."""
    return diversity_service.get(db, user.id, picked)


@router.get("/diversity/companies", response_model=DiversityCompanies)
def list_diversity_companies(
    user: CurrentUser,
    db: DbSession,
    picked: ToCompare,
    paging: Paging,
    held: Held = "all",
    sort: Sort = "amount",
):
    """Every company in the chosen things, with how much of it is the same in them."""
    return diversity_service.companies(db, user.id, picked, held, sort, paging)


@router.get("/fund-analysis", response_model=FundAnalysisOut)
def get_fund_analysis(user: CurrentUser, db: DbSession):
    """The user's mutual funds together: what is inside, how alike they are and how they do against an index."""
    return fund_analysis_service.get(db, user.id)


@router.get("/fund-analysis/costs", response_model=FundCostsOut)
def get_fund_costs(user: CurrentUser, db: DbSession):
    """What the funds cost in a year, from their expense ratios."""
    return fund_analysis_service.costs(db, user.id)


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
    chosen: Choice,
    asset_type: str | None = None,
    ref: str | None = None,
    benchmark: Annotated[list[str] | None, Query()] = None,
    since: date | None = None,
    until: date | None = None,
):
    return portfolio_service.timeline(db, user.id, asset_type, ref, benchmark, since, until, chosen)


@router.get("/timeline/by-holding", response_model=list[HoldingLine])
def get_timeline_by_holding(
    user: CurrentUser,
    db: DbSession,
    chosen: Choice,
    asset_type: str | None = None,
    since: date | None = None,
    until: date | None = None,
):
    return portfolio_service.timeline_by_holding(db, user.id, asset_type, since, until, chosen=chosen)


@router.get("/timeline/compare", response_model=list[ComparedHolding])
def compare_holdings(
    user: CurrentUser,
    db: DbSession,
    holding: Annotated[list[Annotated[str, Field(max_length=100)]], Query(min_length=1, max_length=8)],
    since: date | None = None,
    until: date | None = None,
):
    """What the chosen holdings were worth and gained, side by side. Each is given as type:ref."""
    return portfolio_service.side_by_side(db, user.id, holding, since, until)


@router.get("/sips/timeline", response_model=TimelineOut)
def get_sip_timeline(
    user: CurrentUser,
    db: DbSession,
    sip_id: SipId | None = None,
    benchmark: Annotated[list[str] | None, Query()] = None,
    since: date | None = None,
    until: date | None = None,
    kind: SipKind | None = None,
):
    """One SIP, or all SIPs together, or those of one kind."""
    return portfolio_service.sip_timeline(db, user.id, sip_id, benchmark, since, until, kind)


@router.get("/sips/timeline/by-holding", response_model=list[HoldingLine])
def get_sip_timeline_by_holding(
    user: CurrentUser,
    db: DbSession,
    since: date | None = None,
    until: date | None = None,
    kind: SipKind | None = None,
):
    return portfolio_service.sip_lines(db, user.id, since, until, kind)

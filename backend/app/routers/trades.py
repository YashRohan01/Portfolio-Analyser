from fastapi import APIRouter, BackgroundTasks

from app.dependencies import CurrentUser, DbSession
from app.routers.public_ids import PublicIdRoute
from app.schemas.trades import TradesIn, TradeTotals
from app.services import fund_portfolio_service, trade_service

router = APIRouter(prefix="/trades", tags=["Trades"], route_class=PublicIdRoute)


@router.post("/totals", response_model=TradeTotals)
def get_trade_totals(details: TradesIn, user: CurrentUser, db: DbSession):
    """What each trade comes to and what is held after all of them. Saves nothing."""
    return trade_service.list_totals(db, user.id, details)


@router.post("", status_code=204)
def add_trades(details: TradesIn, user: CurrentUser, db: DbSession, background: BackgroundTasks):
    """Several purchases and sales of one fund, stock or ETF."""
    if details.scheme_code is not None:
        background.add_task(fund_portfolio_service.ensure, details.scheme_code)
    trade_service.add_list(db, user.id, details)

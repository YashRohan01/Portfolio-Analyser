"""The mutual funds of a user together: what is inside them, how alike they are, how they do and what they cost."""

from datetime import timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Mutual_Funds
from app.schemas.fund_analysis import FundAnalysisOut, FundCheckOut, FundCostOut, FundCostsOut
from app.services import analysis_service, fund_facts_service, holding_service, insight_service, portfolio_service
from app.services.contracts import Position

PAIRS_SHOWN = 5
LONGEST_BREAK = timedelta(days=7)  # holidays in a row. After more, NAVs are missing and it is not a change of one day


def _funds(db: Session, user_id: int) -> list[Position]:
    found = portfolio_service.positions(db, user_id, holding_service.ASSET_TYPE)
    return sorted((item for item in found if item.value > 0), key=lambda item: (-item.value, item.name))


def _day_change(fund: Position) -> tuple[Decimal | None, Decimal | None]:
    """In rupees and as a part of the value. Money that came in or went out on the last day is not a change."""
    if fund.price is None or fund.price_date is None or fund.price_before is None:
        return None, None
    day, price = fund.price_before
    before = fund.snapshot_on(day).value
    if not before or not price or fund.price_date - day > LONGEST_BREAK:
        return None, None
    ratio = fund.price / price - 1
    return before * ratio, ratio


def _check(fund: Position) -> FundCheckOut:
    change, ratio = _day_change(fund)
    return FundCheckOut(
        ref=fund.ref,
        name=fund.name,
        invested=fund.invested,
        value=fund.value,
        day_change=change,
        day_change_ratio=ratio,
        yearly_return=portfolio_service.yearly_return(fund.flows, fund.value),
    )


def get(db: Session, user_id: int) -> FundAnalysisOut:
    funds = _funds(db, user_id)
    found = insight_service.look_at(db, funds)
    return FundAnalysisOut(
        inside=analysis_service.look_through(db, funds),
        insights=found.insights,
        funds=[_check(fund) for fund in funds],
        overlaps=[pair for pair in found.overlaps if pair.share > 0][:PAIRS_SHOWN],
    )


def costs(db: Session, user_id: int) -> FundCostsOut:
    """What the fund houses keep in a year. Asked for apart, because its source can be slow."""
    funds = _funds(db, user_id)
    rows = list(db.scalars(select(Mutual_Funds).where(Mutual_Funds.scheme_code.in_([int(item.ref) for item in funds]))))
    facts = fund_facts_service.get(rows) if rows else {}
    ratios = {code: about.expense_ratio for code, about in facts.items() if about.expense_ratio is not None}
    known = [(item, Decimal(str(ratios[int(item.ref)]))) for item in funds if int(item.ref) in ratios]
    money = sum((item.value for item, _ in known), Decimal(0))
    cost = sum((item.value * ratio / 100 for item, ratio in known), Decimal(0))
    return FundCostsOut(
        funds=[FundCostOut(ref=item.ref, expense_ratio=float(ratio)) for item, ratio in known],
        fund_count=len(funds),
        yearly_cost=cost if known else None,
        expense_ratio=float(cost / money * 100) if known else None,
    )

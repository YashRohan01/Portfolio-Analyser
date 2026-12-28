"""The daily job: recurring payments, the newest NAVs and share prices, then the SIP purchases waiting for them."""

import logging
from collections.abc import Callable
from datetime import timedelta

from sqlalchemy import select, union
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.db.session import SessionLocal
from app.models import SIPS, Mutual_Funds, Transactions
from app.services import (
    fund_portfolio_service,
    fund_service,
    kept_answers,
    nav_service,
    recurring_service,
    sip_service,
    stock_price_service,
    world_price_service,
)
from app.utils.dates import today

log = logging.getLogger(__name__)


def refresh_navs(db: Session) -> int:
    """Update the NAV of every fund somebody holds or has a SIP in."""
    used = union(select(Transactions.scheme_code), select(SIPS.scheme_code)).subquery()
    updated = 0
    nav_service.forget_fetches()
    for fund in db.scalars(select(Mutual_Funds).where(Mutual_Funds.scheme_code.in_(select(used)))).all():
        try:
            prices = nav_service.history(fund.scheme_code, until=today() - timedelta(days=1))
        except AppError as exc:
            log.warning("No new NAV for %s: %s", fund.scheme_code, exc.message)
            continue
        if prices and (fund.latest_nav_date is None or prices.last_date > fund.latest_nav_date):
            fund.latest_nav, fund.latest_nav_date = prices.prices[-1], prices.last_date
            updated += 1
    db.commit()
    return updated


def _optional(db: Session, what: str, step: Callable[[Session], int]) -> int:
    """Run a step the portfolio can do without. If it fails, the next run tries again."""
    try:
        return step(db)
    except AppError as exc:
        db.rollback()
        log.warning("Skipped %s: %s", what, exc.message)
        return 0


def run() -> None:
    with SessionLocal() as db:
        paid = recurring_service.run_all(db)  # first, because it needs nothing from outside
        updated = refresh_navs(db)
        stocks = stock_price_service.refresh_traded(db)
        world_price_service.refresh_used(db)
        posted = sip_service.run_all(db)
        _optional(db, "plan names", fund_service.name_plans)
        portfolios = _optional(db, "fund holdings", fund_portfolio_service.refresh)
    kept_answers.prices_changed()  # now that all of it is saved
    log.info(
        "Daily job: %s recurring payments made, %s NAVs and %s stocks updated, %s SIP purchases posted, "
        "holdings of %s funds stored",
        paid,
        updated,
        stocks,
        posted,
        portfolios,
    )


if __name__ == "__main__":  # python -m app.services.daily_service
    logging.basicConfig(level=logging.INFO)
    run()

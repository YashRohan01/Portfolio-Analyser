"""The daily job: newest NAVs and share prices first, then the SIP purchases that were waiting for a NAV."""

import logging
from datetime import timedelta

from sqlalchemy import select, union
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.db.session import SessionLocal
from app.models import SIPS, Mutual_Funds, Transactions
from app.services import nav_service, sip_service, stock_price_service, world_price_service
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


def run() -> None:
    with SessionLocal() as db:
        updated = refresh_navs(db)
        stocks = stock_price_service.refresh_traded(db)
        world_price_service.refresh_used(db)
        posted = sip_service.run_all(db)
    log.info("Daily job: %s NAVs and %s stocks updated, %s SIP purchases posted", updated, stocks, posted)

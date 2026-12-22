"""Searching the fund list in our own database."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import NotFound
from app.models import Mutual_Funds


def _escape_like(text: str) -> str:
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def search(db: Session, query: str, limit: int = 20, include_inactive: bool = False) -> list[Mutual_Funds]:
    """Find funds whose name contains every word of the query, in any order.

    Funds without a NAV are closed or merged, so they are left out unless asked for.
    """
    words = query.split()
    if not words:
        return []
    statement = select(Mutual_Funds)
    for word in words:
        statement = statement.where(Mutual_Funds.scheme_name.ilike(f"%{_escape_like(word)}%"))
    if not include_inactive:
        statement = statement.where(Mutual_Funds.latest_nav.is_not(None))
    statement = statement.order_by(Mutual_Funds.latest_nav_date.desc().nulls_last(), Mutual_Funds.scheme_name).limit(
        limit
    )
    return list(db.scalars(statement))


def get(db: Session, scheme_code: int) -> Mutual_Funds:
    fund = db.get(Mutual_Funds, scheme_code)
    if fund is None:
        raise NotFound(f"No mutual fund has the scheme code {scheme_code}")
    return fund

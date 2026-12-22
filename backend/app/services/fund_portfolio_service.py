"""What each mutual fund holds: filled in slowly, starting with the funds that users have."""

import logging
import time
from collections import defaultdict
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy import delete, func, select, union
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.clients import fund_data_client
from app.clients.fund_data_client import CREDIT, CREDIT_URL, FundPortfolio, ListedScheme
from app.core.config import settings
from app.core.errors import NotFound, SourceUnavailable
from app.db.session import SessionLocal
from app.models import SIPS, FundHoldings, FundPortfolioLinks, FundPortfolios, Mutual_Funds, Transactions
from app.schemas.mutual_funds import FundHoldingRow, FundPortfolioOut, Weight
from app.schemas.pages import PAGE_SIZE, Page, PageRequest, cut
from app.services import fund_service

log = logging.getLogger(__name__)

SHARES = ("Equity", "Foreign Equity")
PAUSE_SECONDS = 0.3  # between two files, to go easy on a free service
GIVE_UP_AFTER = 3  # failures in a row

_catalogue: tuple[str, list[ListedScheme]] | None = None


def _load_catalogue() -> list[ListedScheme]:
    """The list of all schemes, downloaded again only when it has changed."""
    global _catalogue
    mark = fund_data_client.fetch_catalogue_mark()
    if _catalogue is None or _catalogue[0] != mark:
        _catalogue = (mark, fund_data_client.fetch_catalogue())
    return _catalogue[1]


def forget_catalogue() -> None:
    global _catalogue
    _catalogue = None


# ---------- Filling in ----------


def _save(db: Session, listed: ListedScheme, portfolio: FundPortfolio) -> None:
    """Store the newest month in place of the older one, and commit."""
    values = {
        "name": portfolio.name,
        "month": portfolio.month,
        "mark": listed.mark,
        "assets": portfolio.assets,
        "market_cap": portfolio.market_cap,
        "source_url": portfolio.source_url,
        "fetched_at": datetime.now(UTC),
    }
    # The upsert also locks the row, so two runs can't write the same holdings twice.
    portfolio_id = db.scalar(
        insert(FundPortfolios)
        .values(source_id=listed.source_id, **values)
        .on_conflict_do_update(index_elements=["source_id"], set_=values)
        .returning(FundPortfolios.id)
    )
    db.execute(delete(FundHoldings).where(FundHoldings.portfolio_id == portfolio_id))
    if portfolio.holdings:
        db.execute(
            insert(FundHoldings),
            [
                {
                    "portfolio_id": portfolio_id,
                    "position": position,
                    "name": item.name,
                    "isin": item.isin,
                    "industry": item.industry,
                    "asset": item.asset,
                    "weight": item.weight,
                    "cap": item.cap,
                }
                for position, item in enumerate(portfolio.holdings, start=1)
            ],
        )
    known = db.scalars(select(Mutual_Funds.scheme_code).where(Mutual_Funds.scheme_code.in_(listed.scheme_codes))).all()
    if known:
        link = insert(FundPortfolioLinks).values(
            [{"scheme_code": code, "portfolio_id": portfolio_id} for code in known]
        )
        db.execute(
            link.on_conflict_do_update(
                index_elements=["scheme_code"], set_={"portfolio_id": link.excluded.portfolio_id}
            )
        )
    db.commit()


def refresh(db: Session, others: int | None = None) -> int:
    """Bring every fund that users have up to date, then a few of the others. Returns how many were stored."""
    others = settings.FUND_DATA_PER_RUN if others is None else others
    used = set(db.scalars(union(select(Transactions.scheme_code), select(SIPS.scheme_code))))
    stored = dict(db.execute(select(FundPortfolios.source_id, FundPortfolios.mark)).all())
    db.commit()  # don't keep a transaction open during the downloads
    outdated = [item for item in _load_catalogue() if item.scheme_codes and stored.get(item.source_id) != item.mark]
    first = [item for item in outdated if used.intersection(item.scheme_codes)]
    rest = [item for item in outdated if not used.intersection(item.scheme_codes)]
    rest.sort(key=lambda item: item.source_id in stored)  # new ones before newer months

    saved = failures = 0
    for item in [*first, *rest[:others]]:
        try:
            _save(db, item, fund_data_client.fetch_portfolio(item.source_id))
            saved, failures = saved + 1, 0
        except SourceUnavailable:
            failures += 1
            if failures == GIVE_UP_AFTER:
                log.warning("The source for fund holdings stopped answering")
                break
        except Exception:  # one odd file must not stop the others
            db.rollback()
            log.exception("Could not store what %s holds", item.source_id)
        time.sleep(PAUSE_SECONDS)
    return saved


def ensure(scheme_code: int) -> None:
    """Fetch what one fund holds if it isn't stored yet. Runs in the background after a fund is added."""
    with SessionLocal() as db:
        if db.get(FundPortfolioLinks, scheme_code) is not None:
            return
        db.commit()
        try:
            _fetch_one(db, scheme_code)
        except Exception:  # the daily job tries again
            log.warning("Could not fetch what fund %s holds", scheme_code, exc_info=True)


def _fetch_one(db: Session, scheme_code: int) -> bool:
    listed = next((item for item in _load_catalogue() if scheme_code in item.scheme_codes), None)
    if listed is None:
        return False
    _save(db, listed, fund_data_client.fetch_portfolio(listed.source_id))
    return True


# ---------- Reading ----------


@dataclass(frozen=True)
class StoredPortfolio:
    details: FundPortfolios
    holdings: list[FundHoldings]


def stored(db: Session, scheme_codes: list[int]) -> dict[int, StoredPortfolio]:
    """What is known about these funds. Funds that aren't filled in yet are left out."""
    rows = db.execute(
        select(FundPortfolioLinks.scheme_code, FundPortfolios)
        .join(FundPortfolios, FundPortfolios.id == FundPortfolioLinks.portfolio_id)
        .where(FundPortfolioLinks.scheme_code.in_(scheme_codes))
    ).all()
    by_portfolio: dict[int, list[FundHoldings]] = {details.id: [] for _, details in rows}
    for item in db.scalars(
        select(FundHoldings).where(FundHoldings.portfolio_id.in_(by_portfolio)).order_by(FundHoldings.position)
    ):
        by_portfolio[item.portfolio_id].append(item)
    return {code: StoredPortfolio(details, by_portfolio[details.id]) for code, details in rows}


def _one(db: Session, scheme_code: int) -> StoredPortfolio:
    """What one fund holds, fetched right away if nobody has asked for this fund before."""
    fund_service.get(db, scheme_code)
    found = stored(db, [scheme_code]).get(scheme_code)
    if found is None and _fetch_one(db, scheme_code):
        found = stored(db, [scheme_code]).get(scheme_code)
    if found is None:
        raise NotFound("No list of holdings is published for this fund")
    return found


def get(db: Session, scheme_code: int) -> FundPortfolioOut:
    """How a fund is spread, without the list of everything in it."""
    found = _one(db, scheme_code)
    weights = [float(item.weight) for item in found.holdings]
    industries: dict[str, float] = defaultdict(float)
    for item in found.holdings:
        if item.asset in SHARES and item.weight > 0:
            industries[item.industry or "Not known"] += float(item.weight)
    largest = sorted(industries.items(), key=lambda pair: -pair[1])
    return FundPortfolioOut(
        month=found.details.month,
        assets=found.details.assets,
        market_cap=found.details.market_cap,
        source_url=found.details.source_url,
        credit=CREDIT,
        credit_url=CREDIT_URL,
        holding_count=len(weights),
        top_5=round(sum(weights[:5]), 2),
        top_20=round(sum(weights[:20]), 2),
        industries=[Weight(name=name, weight=round(weight, 2)) for name, weight in largest[:PAGE_SIZE]],
    )


def holdings(db: Session, scheme_code: int, paging: PageRequest) -> Page[FundHoldingRow]:
    """The shares, bonds and other things in a fund, largest first."""
    page = cut(_one(db, scheme_code).holdings, paging)
    return Page(total=page.total, items=[FundHoldingRow.model_validate(item) for item in page.items])


def progress(db: Session) -> int:
    """How many schemes are filled in."""
    return db.scalar(select(func.count(FundPortfolios.id)))

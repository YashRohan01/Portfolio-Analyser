"""What each mutual fund holds: filled in slowly, starting with the funds that users have."""

import logging
import re
import time
from collections import defaultdict
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy import Select, delete, func, select, union
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.clients import fund_data_client
from app.clients.fund_data_client import CREDIT, CREDIT_URL, FundPortfolio, ListedScheme
from app.core.config import settings
from app.core.errors import NotFound, SourceUnavailable
from app.db.session import SessionLocal
from app.models import SIPS, FundHoldings, FundPortfolioLinks, FundPortfolios, Mutual_Funds, Stocks, Transactions
from app.schemas.market import HoldingFund, HoldingFunds
from app.schemas.mutual_funds import FundHoldingRow, FundPortfolioOut, Weight
from app.schemas.pages import PAGE_SIZE, Page, PageRequest, cut
from app.services import fund_service, kept_answers

log = logging.getLogger(__name__)

SHARES = ("Equity", "Foreign Equity")
PAUSE_SECONDS = 0.3  # between two files, to go easy on a free service
GIVE_UP_AFTER = 3  # failures in a row
KEEP_ISINS_SECONDS = 6 * 3600  # new companies are rare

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
    kept_answers.prices_changed()


def refresh(db: Session, others: int | None = None) -> int:
    """Bring every fund that users have up to date, then a few of the others. Returns how many were stored."""
    others = settings.FUND_DATA_PER_RUN if others is None else others
    used = set(db.scalars(union(select(Transactions.scheme_code), select(SIPS.scheme_code))))
    etfs = {_plain(name) for name in db.scalars(select(Stocks.name).where(Stocks.kind == "ETF"))}
    stored = dict(db.execute(select(FundPortfolios.source_id, FundPortfolios.mark)).all())
    db.commit()  # don't keep a transaction open during the downloads
    outdated = [item for item in _load_catalogue() if item.scheme_codes and stored.get(item.source_id) != item.mark]

    def is_used(item: ListedScheme) -> bool:
        """ETFs are bought on an exchange, so they are found by their name instead of a scheme code."""
        return bool(used.intersection(item.scheme_codes)) or _plain(item.source_id.split("/")[-1]) in etfs

    first = [item for item in outdated if is_used(item)]
    rest = [item for item in outdated if not is_used(item)]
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


def fetch_missing(db: Session, scheme_codes: list[int]) -> None:
    """Fetch what these funds hold where it isn't stored yet. A fund that can't be fetched stays unknown."""
    known = set(
        db.scalars(select(FundPortfolioLinks.scheme_code).where(FundPortfolioLinks.scheme_code.in_(scheme_codes)))
    )
    for code in scheme_codes:
        if code in known:
            continue
        try:
            _fetch_one(db, code)
        except SourceUnavailable:
            log.warning("The source for fund holdings did not answer")
            return
        except Exception:  # one odd file must not stop the rest
            db.rollback()
            log.exception("Could not store what fund %s holds", code)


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


def stored_by_name(db: Session, names: list[str]) -> dict[str, StoredPortfolio]:
    """The same for ETFs bought on an exchange, where only the name is known."""
    keys = {name: _plain(name) for name in names}
    codes = dict(
        db.execute(
            select(company_key(FundPortfolios.name), func.min(FundPortfolioLinks.scheme_code))
            .join(FundPortfolioLinks, FundPortfolioLinks.portfolio_id == FundPortfolios.id)
            .where(company_key(FundPortfolios.name).in_(keys.values()))
            .group_by(company_key(FundPortfolios.name))
        ).all()
        if keys
        else []
    )
    found = stored(db, list(codes.values())) if codes else {}
    return {name: found[codes[key]] for name, key in keys.items() if key in codes}


# ---------- The other way round: who holds a company ----------


# Fund houses write "Tata Consultancy Services Ltd." and Yahoo writes "... Limited"
_LEFT_OUT = r"(limited|ltd|the|and)"


def company_key(name):
    """A name without what is spelled differently from place to place, for use in a query."""
    return func.regexp_replace(func.lower(name), rf"\m{_LEFT_OUT}\M|[^a-z0-9]", "", "g")


def _plain(name: str) -> str:
    """The same as company_key, worked out here."""
    return re.sub(rf"\b{_LEFT_OUT}\b|[^a-z0-9]", "", name.lower())


def isins_named(name: str) -> Select:
    return select(FundHoldings.isin).where(
        company_key(FundHoldings.name) == _plain(name),
        FundHoldings.isin.is_not(None),
        FundHoldings.asset.in_(SHARES),
    )


def companies_named(db: Session, names: list[str]) -> dict[str, FundHoldings]:
    """A stored row of each of these companies, for its ISIN, industry and size."""
    if not names:
        return {}
    key = company_key(FundHoldings.name)
    rows = db.execute(
        select(key, FundHoldings)
        .where(
            key.in_([_plain(name) for name in names]), FundHoldings.isin.is_not(None), FundHoldings.asset.in_(SHARES)
        )
        .distinct(key)
        .order_by(key, FundHoldings.cap.is_(None), FundHoldings.id)
    )
    found = dict(rows.tuples().all())
    return {name: found[_plain(name)] for name in names if _plain(name) in found}


_isins: tuple[float, dict[str, str]] | None = None  # when it was read, and the ISINs by plain name


def isins_of(db: Session, names: list[str]) -> dict[str, str]:
    """The ISIN of each of these companies that a stored fund holds. The whole list is kept in memory, because
    the search asks for it at every word and comparing names in the database reads every holding."""
    global _isins
    if not names:
        return {}
    if _isins is None or time.monotonic() - _isins[0] > KEEP_ISINS_SECONDS:
        rows = db.execute(
            select(FundHoldings.name, FundHoldings.isin)
            .where(FundHoldings.isin.is_not(None), FundHoldings.asset.in_(SHARES))
            .group_by(FundHoldings.name, FundHoldings.isin)
            .order_by(func.count(), FundHoldings.isin)  # the one that most funds write wins
        )
        known = {_plain(name): isin for name, isin in rows}
        if not known:
            return {}  # nothing is stored yet, so ask again next time
        _isins = (time.monotonic(), known)
    return {name: _isins[1][_plain(name)] for name in names if _plain(name) in _isins[1]}


def forget_isins() -> None:
    global _isins
    _isins = None


@dataclass(frozen=True)
class Owners:
    page: HoldingFunds
    portfolio_ids: list[int]  # of the funds on this page, in the same order


def owners(db: Session, isins: list[str] | Select, paging: PageRequest, only: list[int] | None = None) -> Owners:
    """Every stored fund that holds one of these, those with the largest share of their money in it first.

    `only` limits it to some stored portfolios.
    """
    # Every plan has its own code. Direct growth is the one to show.
    full_name = func.concat(Mutual_Funds.scheme_name, " ", Mutual_Funds.variant)
    shown_plan = (
        select(FundPortfolioLinks.scheme_code)
        .join(Mutual_Funds, Mutual_Funds.scheme_code == FundPortfolioLinks.scheme_code)
        .where(FundPortfolioLinks.portfolio_id == FundPortfolios.id)
        .order_by(full_name.ilike("%direct%").desc(), full_name.ilike("%growth%").desc(), Mutual_Funds.scheme_code)
        .limit(1)
        .scalar_subquery()
    )
    weight = func.sum(FundHoldings.weight)
    found = (
        select(
            FundPortfolios.id,
            shown_plan.label("code"),
            FundPortfolios.name,
            weight.label("weight"),
            FundPortfolios.month,
        )
        .join(FundHoldings, FundHoldings.portfolio_id == FundPortfolios.id)
        .where(FundHoldings.isin.in_(isins))
        .group_by(FundPortfolios.id)
        .having(weight > 0)
        .subquery()
    )
    known = select(found).where(found.c.code.is_not(None))
    if only is not None:
        known = known.where(found.c.id.in_(only))
    rows = db.execute(
        known.order_by(found.c.weight.desc(), found.c.name).limit(paging.limit).offset(paging.offset)
    ).all()
    page = HoldingFunds(
        total=db.scalar(select(func.count()).select_from(known.subquery())),
        items=[HoldingFund(scheme_code=row.code, name=row.name, weight=row.weight, month=row.month) for row in rows],
        funds_checked=progress(db),
        credit=CREDIT,
        credit_url=CREDIT_URL,
    )
    return Owners(page, [row.id for row in rows])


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

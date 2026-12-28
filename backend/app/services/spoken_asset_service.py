"""Which fund, stock or ETF somebody means. Speech has no exact names, so the words are looked up like a search."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.clients import yahoo_client
from app.core.errors import SourceUnavailable
from app.models import Mutual_Funds, Transactions
from app.schemas.mutual_funds import FundOut
from app.schemas.pages import PageRequest
from app.schemas.spoken_investments import InvestmentDraft, SpokenStock
from app.schemas.voice import Highlight
from app.services import fund_service

# Words that people add to a name, or leave out of it
LOOSE = {"mutual", "fund", "funds", "mf", "plan", "scheme", "option", "the", "my", "amc", "sip"}
FIRST = PageRequest(limit=30)


def find(db: Session, user_id: int, draft: InvestmentDraft) -> None:
    """Fills in the fund or stock, or notes that the user has to pick it."""
    if draft.name is None:
        return _note(draft, "The name wasn't clear. Search for it here.")
    if draft.kind == "STOCK":
        draft.stock = _stock(draft.name)
    elif found := _funds(db, draft.name):
        fund, is_sure = _pick(db, user_id, found, draft.name)
        draft.fund = FundOut.model_validate(fund)
        if not is_sure:
            _note(draft, "More than one plan fits what you said. Check that this is yours, such as direct or regular.")
    if draft.fund is None and draft.stock is None:
        _note(draft, f"Nothing called {draft.name} was found. Search for it here.")
    return None


def _note(draft: InvestmentDraft, text: str) -> None:
    draft.notes.append(Highlight(field="name", text=text))


def _funds(db: Session, name: str) -> list[Mutual_Funds]:
    """Funds with all the words, or with all but one when a word was misheard."""
    words = [word for word in fund_service.words_of(name) if word not in LOOSE]
    if not words:
        return []
    if found := fund_service.search(db, " ".join(words), FIRST).items:
        return found
    if len(words) < 3:
        return []
    without = [words[:place] + words[place + 1 :] for place in range(len(words))]
    results = [fund_service.search(db, " ".join(rest), FIRST) for rest in without]
    # The fewest matches belong to the words that say most
    fitting = [result for result in results if result.total]
    return min(fitting, key=lambda result: result.total).items if fitting else []


def _pick(db: Session, user_id: int, found: list[Mutual_Funds], name: str) -> tuple[Mutual_Funds, bool]:
    """The plan that the user already has, or else the closest one. And whether only that one can be meant."""
    said = set(fund_service.words_of(name))
    scheme = fund_service.scheme_words(found[0].full_name)
    plans = [fund for fund in found if fund_service.scheme_words(fund.full_name) == scheme]
    wanted = [word for word in fund_service.scheme_words(name) if word not in LOOSE]
    fits = all(word in scheme for word in wanted)
    codes = [fund.scheme_code for fund in plans]
    query = select(Transactions.scheme_code).where(Transactions.user_id == user_id, Transactions.scheme_code.in_(codes))
    owned = set(db.scalars(query.distinct()))
    mine = [fund for fund in plans if fund.scheme_code in owned]
    if len(mine) == 1:
        return mine[0], fits
    said_plan = "direct" in said or "regular" in said
    # Growth is what nearly everybody has, so only another option has to be said
    of_plan = [fund for fund in plans if fund_service.is_growth(fund)] or plans
    return of_plan[0], fits and (said_plan or len(of_plan) == 1)


def _stock(name: str) -> SpokenStock | None:
    try:
        found = yahoo_client.search(name[:60])
    except SourceUnavailable:
        return None
    # The same share is on both exchanges, and most is traded on NSE
    best = next((item for item in found if item.symbol.endswith(".NS")), found[0] if found else None)
    return best and SpokenStock(symbol=best.symbol, name=best.name)

"""Fund size, smallest amount, launch date and expense ratio, kept in memory and fetched again each day."""

import logging
import re
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass

from app.clients import fund_facts_client
from app.clients.fund_facts_client import ExpenseRatio, PlanFacts
from app.core.errors import SourceUnavailable
from app.models import Mutual_Funds
from app.schemas.market import FundFacts
from app.services.fund_service import is_direct, scheme_words

log = logging.getLogger(__name__)

KEEP_SECONDS = 24 * 3600
RETRY_SECONDS = 600


@dataclass
class _Source[Key, Value]:
    fetch: Callable[[], dict[Key, Value]]
    rows: dict[Key, Value] | None = None
    ask_again_at: float = 0

    def get(self) -> dict[Key, Value]:
        """Without an answer, yesterday's figures are better than none."""
        if time.monotonic() >= self.ask_again_at:
            try:
                self.rows = self.fetch()
                self.ask_again_at = time.monotonic() + KEEP_SECONDS
            except SourceUnavailable as exc:
                log.warning("No fund facts: %s", exc.message)
                self.ask_again_at = time.monotonic() + RETRY_SECONDS
        return self.rows or {}


def _key(scheme: str) -> str:
    """The two sources write "&" and brackets in their own way."""
    text = re.sub(r"\(.*?\)", "", scheme.lower()).replace("&", " and ")
    return re.sub(r"[^a-z0-9]", "", text)


def _expense_ratios() -> dict[str, ExpenseRatio]:
    return {_key(name): value for name, value in fund_facts_client.fetch_expense_ratios().items()}


_lock = threading.Lock()
_plans: _Source[int, PlanFacts]
_ratios: _Source[str, ExpenseRatio]


def forget() -> None:
    global _plans, _ratios
    _plans = _Source(lambda: fund_facts_client.fetch_plans())
    _ratios = _Source(_expense_ratios)


forget()


def get(funds: list[Mutual_Funds]) -> dict[int, FundFacts]:
    """What is known about these funds. Every fund gets an answer, if only an empty one."""
    with _lock:  # so two requests don't download the same file
        plans, ratios = _plans.get(), _ratios.get()
    return {fund.scheme_code: _facts(fund, plans.get(fund.scheme_code), ratios) for fund in funds}


def _facts(fund: Mutual_Funds, plan: PlanFacts | None, ratios: dict[str, ExpenseRatio]) -> FundFacts:
    names = [plan.scheme] if plan else []
    names.append(" ".join(scheme_words(fund.full_name)))
    ratio = next((ratios[key] for name in names if (key := _key(name)) in ratios), None)
    result = FundFacts()
    if ratio:
        result.expense_ratio = ratio.direct if is_direct(fund) else ratio.regular
    if plan:
        result.size_crore, result.size_period = plan.size, plan.size_period
        result.minimum, result.launched = plan.minimum, plan.launched
    return result

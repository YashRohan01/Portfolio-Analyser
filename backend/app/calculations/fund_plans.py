"""Works out the plan and option of funds whose name leaves them out.

AMFI lists some schemes several times under one name, such as four "Motilal Oswal Midcap Fund" rows with
no plan or option. Two facts tell them apart:
- A growth option has one ISIN. An option that pays out has a second one, for reinvesting.
- A direct plan has lower costs than the regular plan, so its NAV is higher.
"""

from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass
from decimal import Decimal

DIRECT, REGULAR = "Direct Plan", "Regular Plan"
GROWTH, PAYOUT = "Growth", "IDCW"


@dataclass(frozen=True)
class ListedFund:
    scheme_code: int
    name: str
    plan: str
    option: str
    has_payout_isin: bool
    has_reinvest_isin: bool
    nav: Decimal


def _option(fund: ListedFund) -> str | None:
    if fund.option:
        return GROWTH if "growth" in fund.option.lower() else PAYOUT
    if fund.has_reinvest_isin:
        return PAYOUT
    return GROWTH if fund.has_payout_isin else None


def missing_variants(funds: Iterable[ListedFund]) -> dict[int, str]:
    """Scheme code to "Direct Plan - Growth", only where it is missing and can be worked out."""
    same_name = defaultdict(list)
    for fund in funds:
        same_name[fund.name, _option(fund)].append(fund)

    found = {}
    for (_, option), group in same_name.items():
        if option is None:
            continue
        unnamed = sorted((fund for fund in group if not fund.plan), key=lambda fund: fund.nav)
        named = {fund.plan for fund in group if fund.plan}
        if len(unnamed) == 2 and not named and unnamed[0].nav < unnamed[1].nav:
            plans = (REGULAR, DIRECT)
        elif len(unnamed) == 1 and named in ({DIRECT}, {REGULAR}):
            plans = (REGULAR,) if named == {DIRECT} else (DIRECT,)
        else:
            continue
        found.update({fund.scheme_code: f"{plan} - {option}" for fund, plan in zip(unnamed, plans, strict=True)})
    return found

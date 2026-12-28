"""Sorts the lines of a statement: who was paid, for what, and what the app has already. Fixed rules, no AI.

Nothing here is a decision. The user sees every guess before it is saved, and is asked about the rest.
"""

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from sqlalchemy.orm import Session

from app.calculations.narrations import (
    ATM,
    is_card_bill,
    is_repayment,
    names_account,
    read_narration,
)
from app.calculations.payees import plain
from app.models import Accounts, StatementLines
from app.services import (
    account_service,
    balance_service,
    category_service,
    entry_service,
    recurring_service,
    sip_service,
)
from app.services.account_service import CARD
from app.services.contracts import AccountMovement
from app.services.merchant_list import ALL

EXPENSE, INCOME, TRANSFER = "EXPENSE", "INCOME", "TRANSFER"
OWN_ACCOUNT = "OWN_ACCOUNT"  # the reason for a transfer
BANK_TYPES = ("SAVINGS", "SALARY", "CURRENT")

MERCHANT_NAMES = {plain(name): name for item, _, _ in ALL for name in item.merchants}


@dataclass
class Sorter:
    account: Accounts
    others: list[Accounts]  # the user's other accounts that are open
    suggester: category_service.Suggester

    def sort(self, line: StatementLines) -> None:
        """Fills in the kind, the payee and the category."""
        text = line.description
        is_in = line.amount > 0
        found = read_narration(text, MERCHANT_NAMES)
        is_transfer, other = self._own_account(text, is_in, found.channel)
        if is_transfer:
            line.kind, line.reason = TRANSFER, OWN_ACCOUNT
            line.other_account_id = other.id if other else None
            line.payee = self._transfer_name(is_in, found.channel, other)
        else:
            line.kind = INCOME if is_in else EXPENSE
            line.payee = found.payee or None
            suggestion = self.suggester.suggest(line.kind, line.payee, found.note)
            line.category_id, line.reason = suggestion.category_id, suggestion.reason
        line.payee_key = plain(line.payee)

    def _own_account(self, text: str, is_in: bool, channel: str | None) -> tuple[bool, Accounts | None]:
        """Whether the money stays with the user, and in which account when that is clear."""
        for item in self.others:
            if names_account(text, item.last4, item.upi_ids):
                return True, item
        if self.account.type == CARD:
            if is_in and is_repayment(text):
                return True, self._only(BANK_TYPES)
        elif not is_in and is_card_bill(text) and any(item.type == CARD for item in self.others):
            return True, self._only((CARD,))
        elif not is_in and channel == ATM and (cash := self._only(("CASH",))):
            return True, cash
        return False, None

    def _only(self, types: tuple[str, ...]) -> Accounts | None:
        found = [item for item in self.others if item.type in types]
        return found[0] if len(found) == 1 else None

    def _transfer_name(self, is_in: bool, channel: str | None, other: Accounts | None) -> str:
        if self.account.type == CARD:
            return "Card bill paid"
        if channel == ATM:
            return "Cash from an ATM"
        if other is None:
            return "Credit card bill"
        return f"From {other.name}" if is_in else f"To {other.name}"


def sorter(db: Session, user_id: int, account: Accounts) -> Sorter:
    others = [item for item in account_service.all_of(db, user_id) if item.id != account.id and item.closed_on is None]
    return Sorter(account, others, category_service.suggester(db, user_id))


# ---------- What the app has already ----------

Day = tuple[date, Decimal]  # a day and an amount, less than zero when it went out
Recorded = dict[Day, list[AccountMovement]]


def day_of(line: StatementLines) -> Day:
    """What makes two transactions duplicates: the same date and the same amount. Nothing else is looked at."""
    return line.line_date, line.amount


def recorded(db: Session, user_id: int, account: Accounts, lines: Sequence[StatementLines]) -> Recorded:
    """What the account has on the days of these lines, with what a SIP or a recurring payment will add there."""
    found: Recorded = defaultdict(list)
    if not lines:
        return found
    first, last = min(item.line_date for item in lines), max(item.line_date for item in lines)
    for item in balance_service.movements(db, user_id):
        if item.account_id == account.id and first <= item.on <= last and item.label != entry_service.CORRECTED:
            found[item.on, item.amount].append(item)
    for what, waiting in (("SIP in ", sip_service), ("", recurring_service)):
        for due in waiting.due_until(db, user_id, last, first):
            if due.account_id == account.id:
                label = f"{what}{due.name}, which is added by itself"
                found[due.on, -due.amount].append(
                    AccountMovement(account.id, due.on, -due.amount, label, "SIP", due.ref)
                )
    return found


def pairs(lines: Sequence[StatementLines], items: Sequence[AccountMovement]) -> list[tuple[StatementLines, str]]:
    """Each line with the transaction it repeats, those with a word in common first. Each is used once."""

    def differ(line: StatementLines, item: AccountMovement) -> bool:
        return not set(plain(item.label).split()) & set(plain(line.payee).split())

    order = sorted(
        (differ(line, item), index, number) for index, line in enumerate(lines) for number, item in enumerate(items)
    )
    result, used_lines, used_items = [], set(), set()
    for _, index, number in order:
        if index not in used_lines and number not in used_items:
            used_lines.add(index)
            used_items.add(number)
            result.append((lines[index], f"{items[number].label}, {items[number].on:%d %b %Y}"))
    return result


def mark_duplicates(db: Session, user_id: int, account: Accounts, lines: Sequence[StatementLines]) -> None:
    """Leaves out duplicates until the user says otherwise. Each transaction in the app stands for one line at most."""
    found = recorded(db, user_id, account, lines)
    by_day: dict[Day, list[StatementLines]] = defaultdict(list)
    for line in lines:
        by_day[day_of(line)].append(line)
    for day, same in by_day.items():
        fresh = [line for line in same if line.same_as is None and not line.is_left_out]
        free = len(found.get(day, ())) - sum(line.same_as is not None for line in same)
        if fresh and free > 0:
            for line, same_as in pairs(fresh, found[day])[:free]:
                line.same_as, line.is_left_out = same_as, True

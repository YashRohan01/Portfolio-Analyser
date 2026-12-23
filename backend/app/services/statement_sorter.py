"""Sorts the lines of a statement: who was paid, for what, and what the app has already. Fixed rules, no AI.

Nothing here is a decision. The user sees every guess before it is saved, and is asked about the rest.
"""

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.calculations.narrations import (
    ATM,
    is_card_bill,
    is_repayment,
    names_account,
    read_narration,
)
from app.calculations.payees import plain
from app.models import Accounts, StatementImports, StatementLines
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

TYPED_NEAR = timedelta(days=3)  # a card payment can reach the bank days later
OTHER_NEAR = timedelta(days=5)  # transfers, SIPs and other investments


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


def _imported(db: Session, account_id: int) -> set[int]:
    """Transactions that came from this account's own statements. Those have exactly the bank's date."""
    return set(
        db.scalars(
            select(StatementLines.entry_id)
            .join(StatementImports, StatementImports.id == StatementLines.import_id)
            .where(StatementImports.account_id == account_id, StatementLines.entry_id.is_not(None))
        )
    )


def _is_same(line: StatementLines, item: AccountMovement, imported: set[int]) -> bool:
    """The amount is the same already. This looks at the dates, and at the names when the dates differ."""
    apart = abs(item.on - line.line_date)
    if item.source == entry_service.SOURCE and not item.is_recurring:
        if item.entry_id in imported:
            return not apart
        if item.label.startswith("Transfer "):
            return apart <= OTHER_NEAR
        shared = set(plain(item.label).split()) & set(plain(line.payee).split())
        return not apart or (apart <= TYPED_NEAR and bool(shared))
    return apart <= OTHER_NEAR


def mark_known(db: Session, user_id: int, account: Accounts, lines: Sequence[StatementLines]) -> int:
    """Leaves out lines that are in the app already. Each transaction there stands for one line at most."""
    if not lines:
        return 0
    first, last = min(item.line_date for item in lines), max(item.line_date for item in lines)
    known: dict[object, list[AccountMovement]] = defaultdict(list)
    for item in balance_service.movements(db, user_id):
        if item.account_id == account.id and item.label != entry_service.CORRECTED:
            known[item.amount].append(item)
    for what, waiting in (("SIP in ", sip_service), ("", recurring_service)):
        for due in waiting.due_until(db, user_id, last + OTHER_NEAR, first - OTHER_NEAR):
            if due.account_id == account.id:
                label = f"{what}{due.name}, which is added by itself"
                known[-due.amount].append(AccountMovement(account.id, due.on, -due.amount, label, "SIP", due.ref))

    imported = _imported(db, account.id)
    pairs = sorted(
        (
            (abs(item.on - line.line_date), index, number)
            for index, line in enumerate(lines)
            for number, item in enumerate(known[line.amount])
            if _is_same(line, item, imported)
        ),
    )
    used: set[tuple[object, int]] = set()
    found = 0
    for _, index, number in pairs:
        line = lines[index]
        if line.same_as is not None or (line.amount, number) in used:
            continue
        used.add((line.amount, number))
        item = known[line.amount][number]
        line.same_as, line.is_left_out = f"{item.label}, {item.on:%d %b %Y}", True
        found += 1
    return found

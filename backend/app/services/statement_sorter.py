"""Sorts the lines of a statement: who was paid, for what, and what the app has already. Fixed rules, no AI.

Nothing here is a decision. The user sees every guess before it is saved, and is asked about the rest.
"""

from collections import defaultdict
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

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
from app.services.merchant_list import ALL, CARD_PAYMENT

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
        if is_transfer and other is None:
            self._card_payment(line, is_in)
        elif is_transfer:
            line.kind, line.reason = TRANSFER, OWN_ACCOUNT
            line.other_account_id = other.id
            line.payee = self._transfer_name(is_in, found.channel, other)
        else:
            line.kind = INCOME if is_in else EXPENSE
            line.payee = found.payee or None
            suggestion = self.suggester.suggest(line.kind, line.payee, found.note)
            line.category_id, line.reason = suggestion.category_id, suggestion.reason
        line.payee_key = plain(line.payee)

    def _card_payment(self, line: StatementLines, is_in: bool) -> None:
        """A card was paid back, and several accounts could be the other one. So this side is counted alone."""
        line.kind = INCOME if is_in else EXPENSE
        line.payee = "Card bill paid" if is_in else "Credit card bill"
        known = self.suggester.suggest(line.kind, line.payee)
        line.category_id, line.reason = known.category_id, known.reason
        if known.reason not in ("REMEMBERED", "KEYWORD", "ASK"):
            line.category_id, line.reason = self.suggester.built_in(CARD_PAYMENT), "WORDS"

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

    def _transfer_name(self, is_in: bool, channel: str | None, other: Accounts) -> str:
        if self.account.type == CARD:
            return "Card bill paid"
        if channel == ATM:
            return "Cash from an ATM"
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


@dataclass
class Earlier:
    """What the saved statements of an account have on some days."""

    by_day: dict[Day, list[StatementLines]]  # the lines of the statement that has the most of them
    names: dict[int, str]  # the file each statement came from
    entry_ids: set[int]  # the transactions these statements added


def earlier(db: Session, account: Accounts, lines: Sequence[StatementLines]) -> Earlier:
    result = Earlier({}, {}, set())
    if not lines:
        return result
    first, last = min(item.line_date for item in lines), max(item.line_date for item in lines)
    rows = db.execute(
        select(StatementLines, StatementImports.file_name)
        .join(StatementImports, StatementImports.id == StatementLines.import_id)
        .where(
            StatementImports.account_id == account.id,
            StatementImports.status == "SAVED",
            StatementLines.line_date.between(first, last),
        )
        .order_by(StatementImports.saved_at, StatementImports.id, StatementLines.position)
    ).all()
    copies: dict[Day, dict[int, list[StatementLines]]] = defaultdict(lambda: defaultdict(list))
    for line, name in rows:
        copies[day_of(line)][line.import_id].append(line)
        result.names[line.import_id] = name
        if line.entry_id is not None:
            result.entry_ids.add(line.entry_id)
    # Each statement shows the same account, so two that overlap don't make two payments out of one. A statement that
    # was downloaded during its last day can have fewer than a later one.
    result.by_day = {day: max(statements.values(), key=len) for day, statements in copies.items()}
    return result


def recorded(
    db: Session, user_id: int, account: Accounts, lines: Sequence[StatementLines], known: Earlier | None = None
) -> Recorded:
    """What the account has on the days of these lines, with what a SIP or a recurring payment will add there.

    What came with a statement isn't in it, nor what an earlier statement was found to repeat.
    """
    found: Recorded = defaultdict(list)
    if not lines:
        return found
    known = known or earlier(db, account, lines)
    first, last = min(item.line_date for item in lines), max(item.line_date for item in lines)
    for item in balance_service.movements(db, user_id):
        is_here = item.account_id == account.id and first <= item.on <= last
        if is_here and item.label != entry_service.CORRECTED and item.entry_id not in known.entry_ids:
            found[item.on, item.amount].append(item)
    for what, waiting in (("SIP in ", sip_service), ("", recurring_service)):
        for due in waiting.due_until(db, user_id, last, first):
            if due.account_id == account.id:
                label = f"{what}{due.name}, which is added by itself"
                found[due.on, -due.amount].append(
                    AccountMovement(account.id, due.on, -due.amount, label, "SIP", due.ref)
                )
    for day, same in known.by_day.items():
        taken = [line.same_as for line in same if line.same_as is not None and line.repeats_id is None]
        if taken and day in found:
            left = sorted(found[day], key=lambda item: _says(item) not in taken)[len(taken) :]
            if left:
                found[day] = left
            else:
                del found[day]
    return found


def _says(item: AccountMovement) -> str:
    return f"{item.label}, {item.on:%d %b %Y}"


def _match[Item](
    lines: Sequence[StatementLines], items: Sequence[Item], differ: Callable[[StatementLines, Item], object]
) -> list[tuple[StatementLines, Item]]:
    """Puts each line with one item, those that differ least first. Each is used once."""
    order = sorted(
        (differ(line, item), index, number) for index, line in enumerate(lines) for number, item in enumerate(items)
    )
    result, used_lines, used_items = [], set(), set()
    for _, index, number in order:
        if index not in used_lines and number not in used_items:
            used_lines.add(index)
            used_items.add(number)
            result.append((lines[index], items[number]))
    return result


def pairs(lines: Sequence[StatementLines], items: Sequence[AccountMovement]) -> list[tuple[StatementLines, str]]:
    """Each line with the transaction it repeats, those with a word in common first."""

    def differ(line: StatementLines, item: AccountMovement) -> bool:
        return not set(plain(item.label).split()) & set(plain(line.payee).split())

    return [(line, _says(item)) for line, item in _match(lines, items, differ)]


def _mark_repeats(by_day: dict[Day, list[StatementLines]], known: Earlier) -> None:
    """Leaves out what another saved statement of the account has too. The user can't add these a second time."""
    for day, same in by_day.items():
        linked = {line.repeats_id for line in same if line.repeats_id is not None}
        there = [line for line in known.by_day.get(day, ()) if (line.repeats_id or line.id) not in linked]
        fresh = [line for line in same if line.repeats_id is None]
        for line, other in _match(
            fresh, there, lambda line, item: (line.description != item.description, line.payee_key != item.payee_key)
        ):
            line.repeats_id = other.repeats_id or other.id
            line.same_as, line.is_left_out = known.names[other.import_id], True


def mark_duplicates(db: Session, user_id: int, account: Accounts, lines: Sequence[StatementLines]) -> None:
    """Leaves out duplicates until the user says otherwise. Each transaction in the app stands for one line at most."""
    known = earlier(db, account, lines)
    by_day: dict[Day, list[StatementLines]] = defaultdict(list)
    for line in lines:
        by_day[day_of(line)].append(line)
    _mark_repeats(by_day, known)
    found = recorded(db, user_id, account, lines, known)
    for day, every in by_day.items():
        same = [line for line in every if line.repeats_id is None]
        fresh = [line for line in same if line.same_as is None and not line.is_left_out]
        free = len(found.get(day, ())) - sum(line.same_as is not None for line in same)
        if fresh and free > 0:
            for line, same_as in pairs(fresh, found[day])[:free]:
                line.same_as, line.is_left_out = same_as, True

"""What to point out before a transaction is saved. Nothing here stops the user from saving it."""

from datetime import timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.calculations.payees import plain
from app.models import AccountEntries
from app.schemas.entries import EntryDraft, Warning
from app.services import balance_service, entry_service, recurring_service, sip_service
from app.services.account_service import CARD
from app.services.balance_service import Book
from app.utils.dates import today
from app.utils.money import rupees

ZERO = Decimal(0)
NEAR = timedelta(days=5)  # banks take an instalment a few days before or after its date


def check(db: Session, user_id: int, draft: EntryDraft, entry_id: int | None = None) -> list[Warning]:
    """Compares the draft with the balance and with what is saved already. `entry_id` is the one being edited."""
    found = balance_service.book(db, user_id)
    account = found.accounts.get(draft.account_id)
    if account is None:
        return []
    editing = entry_service.find(db, user_id, entry_id) if entry_id is not None else None
    warnings = []
    for owned in (account, found.accounts.get(draft.to_account_id)):
        if owned and owned.opened_on and draft.entry_date and draft.entry_date < owned.opened_on:
            start = f"{owned.opened_on:%d %b %Y}"
            text = f"{owned.name} starts on {start}, so this earlier transaction won't change its balance."
            warnings.append(Warning(kind="DATE", text=text))
    if draft.amount is None:
        return warnings
    if draft.kind != "INCOME" and not warnings:
        warnings += _short(found, draft, editing)
    return warnings + (_duplicates(db, user_id, draft, entry_id) or _instalment(db, user_id, draft, found, entry_id))


def _short(found: Book, draft: EntryDraft, editing: AccountEntries | None) -> list[Warning]:
    account = found.accounts[draft.account_id]
    if account.type == CARD and account.credit_limit is None:
        return []
    left = found.available(account.id)
    if editing is not None:  # as if it was not there yet
        left -= sum(
            (item.amount for item in found.movements[account.id] if item.entry_id == editing.id),
            ZERO,
        )
    if draft.amount <= left:
        return []
    if account.type == CARD:
        text = f"{account.name} has {rupees(max(left, ZERO))} of its limit left, and this is {rupees(draft.amount)}."
        return [Warning(kind="LIMIT", text=text)]
    return [Warning(kind="BALANCE", text=f"{account.name} has {rupees(left)}, and this is {rupees(draft.amount)}.")]


def _duplicates(db: Session, user_id: int, draft: EntryDraft, entry_id: int | None) -> list[Warning]:
    """The same amount from the same account on the same day, unless the payees differ."""
    day = draft.entry_date or today()
    same = db.scalars(
        select(AccountEntries).where(
            AccountEntries.user_id == user_id,
            AccountEntries.account_id == draft.account_id,
            AccountEntries.kind == draft.kind,
            AccountEntries.amount == draft.amount,
            AccountEntries.entry_date == day,
            AccountEntries.id != (entry_id or 0),
        )
    )
    key = plain(draft.payee)
    for entry in same:
        if draft.kind == "TRANSFER":
            if entry.to_account_id != draft.to_account_id:
                continue
        elif key and entry.payee_key and key != entry.payee_key:
            continue
        payee = f" for {entry.payee}" if entry.payee else ""
        when = "today" if day == today() else f"on {day:%d %b %Y}"
        return [Warning(kind="DUPLICATE", text=f"You already saved {rupees(entry.amount)}{payee} {when}.")]
    return []


def _instalment(db: Session, user_id: int, draft: EntryDraft, found: Book, entry_id: int | None) -> list[Warning]:
    """What is counted by itself, such as a SIP or a recurring payment, and is now also being typed as an expense."""
    if draft.kind != "EXPENSE":
        return []
    day = draft.entry_date or today()
    for item in found.movements[draft.account_id]:
        counts_itself = item.source != entry_service.SOURCE or item.is_recurring
        if (
            counts_itself
            and item.entry_id != (entry_id or 0)
            and item.amount == -draft.amount
            and abs(item.on - day) <= NEAR
        ):
            text = f"{rupees(draft.amount)} on {item.on:%d %b %Y} is already counted: {item.label}. Is this the same?"
            return [Warning(kind="DUPLICATE", text=text)]
    for what, waiting in (("SIP in", sip_service), ("payment for", recurring_service)):
        for due in waiting.due_until(db, user_id, day + NEAR, day - NEAR):
            if due.account_id == draft.account_id and due.amount == draft.amount:
                text = (
                    f"Your {rupees(due.amount)} {what} {due.name} on {due.on:%d %b %Y} will be counted by itself. "
                    "Is this the same?"
                )
                return [Warning(kind="DUPLICATE", text=text)]
    return []

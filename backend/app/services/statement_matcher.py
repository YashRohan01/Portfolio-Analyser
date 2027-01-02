"""Suggests which account a statement is for. The user sees every suggestion and confirms or corrects it."""

from collections.abc import Sequence

from sqlalchemy.orm import Session

from app.calculations.banks import find_bank
from app.calculations.card_summary import CardSummary
from app.calculations.statement_owner import bank_of, last4_of
from app.core.errors import InvalidRequest
from app.models import Accounts
from app.schemas.statements import StatementLook
from app.services import account_service, statement_process, statement_reader
from app.services.account_service import CARD
from app.services.statement_reader import ReadStatement
from app.utils.dates import today

WITHOUT_STATEMENTS = ("CASH",)


def _bank(account: Accounts) -> str | None:
    """People often write the bank into the name only."""
    return find_bank(account.bank or "") or find_bank(account.name)


def _match(
    accounts: Sequence[Accounts], bank: str | None, last4: str | None
) -> tuple[Accounts | None, str | None, int]:
    """The account, why it is that one, and how many fit as well."""
    if last4:
        same = [item for item in accounts if item.last4 == last4]
        at_bank = [item for item in same if not bank or _bank(item) in (bank, None)]
        if len(at_bank) == 1:
            return at_bank[0], "NUMBER", 1
        # Another number is another account
        accounts = same or [item for item in accounts if not item.last4]
    if bank:
        same = [item for item in accounts if _bank(item) == bank]
        if same:
            return (same[0], "BANK", 1) if len(same) == 1 else (None, None, len(same))
        accounts = [item for item in accounts if _bank(item) is None]
    return (accounts[0], "ONLY", 1) if len(accounts) == 1 else (None, None, len(accounts))


def look(db: Session, user_id: int, name: str, content: bytes, password: str | None) -> StatementLook:
    db.commit()  # hands the connection back while the file is read
    found = statement_process.read(user_id, content, password)
    days = [row.on for row in found.table.rows if row.on <= today()]
    if not days:
        raise InvalidRequest(statement_reader.IN_FUTURE)
    bank, last4 = bank_of(found.text, name), last4_of(found.text)
    accounts = [
        item
        for item in account_service.all_of(db, user_id)
        if item.closed_on is None and item.type not in WITHOUT_STATEMENTS and (item.type == CARD) == found.is_card
    ]
    account, match, possible = _match(accounts, bank, last4)
    return StatementLook(
        bank=bank,
        is_card=found.is_card,
        last4=last4,
        since=min(days),
        until=max(days),
        lines=len(days),
        account_id=account.id if account else None,
        match=match,
        possible=possible,
    )


def fill_missing(account: Accounts, found: ReadStatement, name: str) -> None:
    """Takes over what the statement says about an account, where the user left it empty. The caller commits."""
    summary: CardSummary = found.summary
    facts: dict[str, object] = {"bank": bank_of(found.text, name), "last4": last4_of(found.text)}
    if account.type == CARD:
        facts |= {
            "credit_limit": summary.limit,
            "statement_day": summary.printed_on and summary.printed_on.day,
            "due_day": summary.due_on and summary.due_on.day,
        }
    for field, value in facts.items():
        if value is not None and getattr(account, field) is None:
            setattr(account, field, value)

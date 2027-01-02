"""Purchases on EMI in a card statement. No files or database here.

Under the payments, some banks such as Kotak list each loan again in full: "IBIBO GROUP, 15 Dec, 11,796.05".
It looks like a purchase but isn't part of the bill, because only its instalments are.
"""

import re
from collections.abc import Sequence
from datetime import date
from decimal import Decimal

from dateutil.relativedelta import relativedelta

from app.calculations.payees import plain
from app.calculations.statement_table import StatementRow

ZERO = Decimal(0)
INSTALMENT = re.compile(r"^EMI (PRIN|INT|CONV)[A-Z]*\b(?: FOR\b)?[\s:\-]*(.+?)\s*(?:\(|$)", re.I)


def _loans(rows: Sequence[StatementRow]) -> list[StatementRow]:
    """Everything that was bought where a loan is from. Banks cut the name off in the lines of an instalment."""
    names = {plain(found.group(2)) for row in rows if (found := INSTALMENT.match(row.text))}
    names.discard("")
    return [row for row in rows if row.amount < 0 and plain(row.text).startswith(tuple(names))] if names else []


def _listed_twice(rows: Sequence[StatementRow], until: date) -> list[StatementRow]:
    """Without the figures of the bill: a loan from before this month, or a purchase beside the line that split it."""
    found = []
    for loan in _loans(rows):
        turned = [
            row
            for row in rows
            if row.amount == -loan.amount and row.on == loan.on and (name := INSTALMENT.match(row.text))
            and plain(loan.text).startswith(plain(name.group(2)))
        ]  # fmt: skip
        bought = [row for row in rows if row.amount == loan.amount and plain(row.text) == plain(loan.text)]
        if loan.on < until - relativedelta(months=1) or (turned and len(bought) > 1 and loan is bought[-1]):
            found.append(loan)
    return found


def without_loans(
    rows: Sequence[StatementRow], opening: Decimal | None, closing: Decimal | None, until: date
) -> list[StatementRow]:
    """The rows that make up the bill. Where the bill says what was owed before and after, it decides."""
    if opening is None or closing is None:
        extra = _listed_twice(rows, until)
    else:
        too_much = closing - opening - sum((row.amount for row in rows), ZERO)
        loans = _loans(rows)[::-1]
        alone = next(([row] for row in loans if too_much and row.amount == -too_much), None)
        listed = _listed_twice(rows, until)
        together = listed if listed and sum((row.amount for row in listed), ZERO) == -too_much else []
        extra = alone or together
    return [row for row in rows if not any(row is item for item in extra)]

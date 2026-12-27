"""Finding transactions by exactly what was typed: letters in a name, or an amount. Nothing is guessed.

Every word has to be found somewhere in the row, so "hdfc groceries" finds the groceries paid from HDFC. A number is
also compared with the amount: 450 finds 450 and 450.75, and 450.7 only finds what starts like that.
"""

import re
from collections.abc import Sequence
from datetime import date
from decimal import Decimal

from sqlalchemy import ColumnElement, and_, func, or_

from app.schemas.narrowing import Narrowing

RUPEES = re.compile(r"(?:₹|\brs\b\.?|\binr\b)\s*(?=\d)", re.IGNORECASE)
NUMBER = re.compile(r"\d[\d,]{0,20}(?:\.(\d{1,2}))?")


def _words(q: str | None) -> list[str]:
    return RUPEES.sub("", q or "").split()


def _amounts(word: str) -> tuple[Decimal, Decimal] | None:
    """The amounts a number stands for: from the first up to, but without, the second."""
    found = NUMBER.fullmatch(word)
    if found is None:
        return None
    first = Decimal(word.replace(",", ""))
    return first, first + Decimal(1).scaleb(-len(found[1] or ""))


def conditions(
    asked: Narrowing, *, texts: Sequence[ColumnElement], amount: ColumnElement, on: ColumnElement, accounts: Sequence
) -> list[ColumnElement]:
    """For a query. `accounts` are the columns with an account, and one of them has to be among those asked for."""
    result = []
    size = func.abs(amount)
    for word in _words(asked.q):
        fits = [text.icontains(word, autoescape=True) for text in texts]
        if limits := _amounts(word):
            fits.append(and_(size >= limits[0], size < limits[1]))
        result.append(or_(*fits))
    if asked.account_ids:
        result.append(or_(*(column.in_(asked.account_ids) for column in accounts)))
    if asked.since is not None:
        result.append(on >= asked.since)
    if asked.until is not None:
        result.append(on <= asked.until)
    if asked.lowest is not None:
        result.append(size >= asked.lowest)
    if asked.highest is not None:
        result.append(size <= asked.highest)
    return result


def fits(asked: Narrowing, *, texts: Sequence[str | None], amount: Decimal, on: date, account_id: int | None) -> bool:
    """The same for a row that had to be worked out first."""
    known, size = [text.lower() for text in texts if text], abs(amount)
    for word in _words(asked.q):
        limits = _amounts(word)
        is_amount = limits is not None and limits[0] <= size < limits[1]
        if not is_amount and not any(word.lower() in text for text in known):
            return False
    return (
        (not asked.account_ids or account_id in asked.account_ids)
        and (asked.since is None or on >= asked.since)
        and (asked.until is None or on <= asked.until)
        and (asked.lowest is None or size >= asked.lowest)
        and (asked.highest is None or size <= asked.highest)
    )

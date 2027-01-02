"""Finds what a card statement prints beside its list of payments: the total due, the limit and the dates.

A figure stands after its label, or below it. What is not clearly there is left empty. No files or database here.
"""

import re
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from app.calculations.statement_table import Word, money, printed_lines, split_date

IS_CARD = re.compile(r"credit\s+card|card\s+(no|number)|minimum\s+(amount|payment)\s+due", re.I)
IS_BILL = re.compile(
    r"payment\s+due\s+date|minimum\s+(amount|payment)?\s*due|total\s+(amount\s+|payment\s+)?dues?\b", re.I
)

LABELS = {
    "before": r"(previous|last) (statement )?(amount due|balance|dues?|total due|outstanding)|opening balance",
    "due": r"total (amount )?(payment )?dues?|total amount payable|total outstanding|new balance",
    "limit": r"(total )?credit limit",
    "due_on": r"(payment )?due date|pay by",
    "printed_on": r"(statement|bill|billing) (generation )?date",
}
AT_START = {
    name: re.compile(rf"^({words})\b[\s:.\-]*(?:\((?:rs\.?|inr|in rs\.?|₹)\))?[\s:]*", re.I)
    for name, words in LABELS.items()
}
BELOW = 40.0  # points between a label and the figure under it


@dataclass(frozen=True)
class CardSummary:
    due: Decimal | None = None  # less than zero when the bank owes the user
    before: Decimal | None = None  # what was due on the statement before
    limit: Decimal | None = None
    due_on: date | None = None
    printed_on: date | None = None


def is_card(text: str) -> bool:
    """Whether a statement is one of a credit card. The words of a bill stand in it, besides those of a card."""
    return bool(IS_CARD.search(text) and IS_BILL.search(text))


@dataclass(frozen=True)
class _Phrase:
    """Words that stand together."""

    text: str
    x0: float
    x1: float
    top: float


def _phrases(line: Sequence[Word]) -> list[_Phrase]:
    result: list[_Phrase] = []
    for word in line:
        if result and word.x0 - result[-1].x1 < (word.bottom - word.top) * 0.6:
            last = result[-1]
            result[-1] = _Phrase(f"{last.text} {word.text}", last.x0, word.x1, last.top)
        else:
            result.append(_Phrase(word.text, word.x0, word.x1, word.top))
    return result


def _amount(text: str) -> Decimal | None:
    found = money(text)
    if found is None:
        return None
    return -abs(found.value) if found.side == "CR" else found.value


def _day(text: str) -> date | None:
    found = split_date(text)
    return found[0] if found and not found[1] else None


def _value(name: str, rest: str, label: _Phrase, line: Sequence[_Phrase], below: Iterable[Sequence[_Phrase]]):
    read = _day if name.endswith("_on") else _amount
    if rest:
        return read(rest)
    after = next((item for item in line if item.x0 > label.x1), None)
    if after is not None and (found := read(after.text)) is not None:
        return found
    for lower in below:
        under = [item for item in lower if item.x0 < label.x1 and label.x0 < item.x1]
        if under:
            return read(under[0].text)
    return None


def _found(pages: Iterable[Iterable[Word]]) -> dict[str, Decimal | date]:
    result: dict[str, Decimal | date] = {}
    for page in pages:
        lines = [_phrases(line) for line in printed_lines(page)]
        for number, line in enumerate(lines):
            for label in line:
                for name, words in AT_START.items():
                    start = words.match(label.text)
                    if start is None or name in result:
                        continue
                    below = [item for item in lines[number + 1 : number + 4] if item[0].top - label.top < BELOW]
                    value = _value(name, label.text[start.end() :].strip(), label, line, below)
                    if value is not None:
                        result[name] = value
    return result


def read_summary(pages: Iterable[Iterable[Word]]) -> CardSummary:
    found = _found(pages)
    if found.get("limit") is not None and found["limit"] <= 0:
        del found["limit"]
    return CardSummary(**found)


def cells_as_words(grid: Iterable[Sequence[str]]) -> list[Word]:
    """The cells of a sheet, placed as if they were printed."""
    return [
        Word(" ".join(cell.split()), column * 100, column * 100 + 90, row * 12, row * 12 + 8)
        for row, cells in enumerate(grid)
        for column, cell in enumerate(cells)
        if cell and cell.strip()
    ]

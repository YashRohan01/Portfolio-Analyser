"""Turns the table of a bank or card statement into dated amounts, whichever bank it is from.

Banks name and order their columns differently, so the columns are found by their headings. The running balance,
where there is one, tells which way an amount went and whether a line is missing. No files or database here.
"""

import re
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field, replace
from datetime import date
from decimal import Decimal

ZERO = Decimal(0)
MONTHS = {name: number for number, name in enumerate(
    ("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"), start=1
)}  # fmt: skip

DAY_FIRST = re.compile(r"(\d{1,2})[/.\- ](\d{1,2})[/.\- ](\d{4}|\d{2})(?!\d)")
MONTH_NAME = re.compile(r"(\d{1,2})[/.\- ]?([a-z]{3,9})[/.\-, ']*(\d{4}|\d{2})(?!\d)", re.I)
NAME_FIRST = re.compile(r"([a-z]{3,9})[. ]+(\d{1,2}),? +(\d{4})(?!\d)", re.I)
YEAR_FIRST = re.compile(r"(\d{4})[/.\-](\d{1,2})[/.\-](\d{1,2})(?!\d)")
CLOCK = re.compile(r"^[\s|,T]*\d{1,2}:\d{2}(:\d{2})?(\.\d+)?\s*([ap]m\b)?[\s|,]*", re.I)

CURRENCY = r"(?:₹|`|rs\.?|inr|c(?=\s))"
MONEY = re.compile(
    rf"^\(?\s*([+\-−]?)\s*{CURRENCY}?\s*([+\-−]?)\s*(\d[\d,]*(?:\.\d{{1,2}})?|\.\d{{1,2}})\s*\)?\s*([+\-−]|cr|dr|c|d)?\.?$",
    re.I,
)

# Printed in the middle of a card's list, above the payments that follow or beside one of them
SECTION = re.compile(
    r"^(purchases? made\b|(retail )?purchases and\b|payments? (and|&) (other )?credits?\b|emi (&|and) loans?\b"
    r"|other (fees|charges)\b|(primary|add-?on) card\b)",
    re.I,
)
OFFER = re.compile(r"\(?\bconvert to emi\b\)?", re.I)
OPENING = re.compile(r"\b(opening balance|brought forward|b/f|closing balance|carried forward|c/f)\b", re.I)


# ---------- Reading one cell ----------


def split_date(text: str) -> tuple[date, str] | None:
    """The date a text starts with, and what comes after it. Indian statements write the day first."""
    text = re.sub(r"([/.\-])\s+(?=\d)", r"\1", text.strip())  # a date that was broken over two lines
    for pattern, order in ((YEAR_FIRST, "ymd"), (DAY_FIRST, "dmy"), (MONTH_NAME, "dmy"), (NAME_FIRST, "mdy")):
        found = pattern.match(text)
        if not found:
            continue
        part = dict(zip(order, found.groups(), strict=True))
        month = MONTHS.get(part["m"][:3].lower()) if part["m"].isalpha() else int(part["m"])
        year = int(part["y"])
        try:
            day = date(year + 2000 if year < 100 else year, month or 0, int(part["d"]))
        except ValueError:
            continue
        return day, CLOCK.sub("", text[found.end() :]).strip()
    return None


@dataclass(frozen=True)
class Money:
    value: Decimal
    side: str | None = None  # CR or DR where the statement says so
    is_plus: bool = False


def money(text: str | None) -> Money | None:
    """An amount as printed, such as "1,25,000.50 Cr". Nothing for an empty cell or a dash."""
    found = MONEY.match((text or "").strip())
    if not found:
        return None
    before, after, digits, end = found.groups()
    end = (end or "").upper()
    signs = {before, after, end}
    value = Decimal(digits.replace(",", ""))
    if signs & {"-", "−"} or (text or "").strip().startswith("("):
        value = -value
    side = {"C": "CR", "CR": "CR", "D": "DR", "DR": "DR"}.get(end)
    return Money(value, side, "+" in signs)


# ---------- Finding the columns ----------


@dataclass(frozen=True)
class Columns:
    """Where each thing is. The numbers are positions of cells in a row."""

    date: int
    text: tuple[int, ...]
    debit: int | None = None
    credit: int | None = None
    amount: int | None = None
    side: int | None = None  # says Dr or Cr
    balance: int | None = None
    balance_side: int | None = None

    @property
    def figures(self) -> list[int]:
        return [item for item in (self.debit, self.credit, self.amount, self.balance) if item is not None]


OUT = ("paid out", "money out")
IN = ("paid in", "money in")


def _role(heading: str) -> str | None:
    words = re.sub(r"[^a-z]+", " ", heading.lower()).split()
    text = " ".join(words)
    if not words or len(words) > 7:
        return None
    if "balance" in words:
        return "balance"
    if re.fullmatch(r"(dr cr|cr dr|debit credit|credit debit|(transaction |txn |tran )?type)( indicator)?", text):
        return "side"
    if {"withdrawal", "withdrawals", "withdrawl", "debit", "debits", "dr"} & set(words) or text in OUT:
        return "debit"
    if {"deposit", "deposits", "credit", "credits", "cr"} & set(words) or text in IN:
        return "credit"
    if {"date", "dt"} & set(words):
        return "value date" if words[0] in ("value", "post", "posting", "posted") else "date"
    if {"narration", "description", "particulars", "particular", "details", "remarks", "merchant"} & set(words):
        return "text"
    if {"amount", "amt"} & set(words) and not {"intl", "international", "foreign", "usd"} & set(words):
        return "amount"
    return None


def find_columns(headings: Sequence[str]) -> Columns | None:
    """The columns, if these are the headings of a table of transactions."""
    roles = [_role(heading) for heading in headings]

    def first(role: str) -> int | None:
        return roles.index(role) if role in roles else None

    day = first("date") if "date" in roles else first("value date")
    texts = tuple(index for index, role in enumerate(roles) if role == "text")
    debit, credit, amount, balance = first("debit"), first("credit"), first("amount"), first("balance")
    if day is None or not texts or (amount is None and debit is None and credit is None):
        return None
    if amount is not None and (debit is None) != (credit is None):  # "Amount" beside a lone "Dr" or "Cr" column
        debit = credit = None
    if debit is not None or credit is not None:
        amount = None
    sides = [index for index, role in enumerate(roles) if role == "side"]
    after = [index for index in sides if balance is not None and index > balance]
    before = [index for index in sides if index not in after]
    return Columns(
        date=day,
        text=texts,
        debit=debit,
        credit=credit,
        amount=amount,
        side=before[0] if before else None,
        balance=balance,
        balance_side=after[0] if after else None,
    )


# ---------- From cells to transactions ----------


@dataclass(frozen=True)
class StatementRow:
    on: date
    text: str
    amount: Decimal  # into the account, or out of it when less than zero
    balance: Decimal | None = None


@dataclass
class StatementTable:
    rows: list[StatementRow] = field(default_factory=list)
    unread: int = 0  # lines with a date and a figure that made no sense
    breaks: int = 0  # places where the running balance does not follow

    @property
    def score(self) -> int:
        return len(self.rows) - 2 * self.breaks - 2 * self.unread

    @property
    def opening(self) -> Decimal | None:
        moved = ZERO
        for row in self.rows:
            moved += row.amount
            if row.balance is not None:
                return row.balance - moved
        return None

    @property
    def closing(self) -> Decimal | None:
        opening = self.opening
        return None if opening is None else opening + sum((row.amount for row in self.rows), ZERO)


@dataclass
class RawRow:
    """One transaction as it is printed."""

    on: date
    text: list[str]
    debit: Money | None = None
    credit: Money | None = None
    amount: Money | None = None
    side: str | None = None
    balance: Money | None = None
    balance_side: str | None = None


def _side(text: str | None) -> str | None:
    word = re.sub(r"[^a-z]", "", (text or "").lower())
    return {"d": "DR", "c": "CR"}.get(word[:1]) if word in ("d", "c", "dr", "cr", "debit", "credit") else None


def _signed(raw: RawRow, is_card: bool, has_minus: bool) -> Decimal | None:
    """The amount with its direction, or nothing when the row alone does not say."""
    if raw.debit or raw.credit:
        return (raw.credit.value if raw.credit else ZERO) - (raw.debit.value if raw.debit else ZERO)
    found = raw.amount
    if found is None:
        return ZERO
    side = raw.side or found.side
    if side:
        return found.value if side == "CR" else -found.value
    if is_card:  # a card lists what was spent, and marks what was paid back
        return abs(found.value) if found.is_plus or found.value < 0 else -found.value
    if found.value < 0 or found.is_plus or has_minus:
        return found.value
    return None


def _count_breaks(rows: Sequence[StatementRow]) -> int:
    breaks, last, moved = 0, None, ZERO
    for row in rows:
        moved += row.amount
        if row.balance is not None:
            if last is not None and last + moved != row.balance:
                breaks += 1
            last, moved = row.balance, ZERO
    return breaks


def _in_order(raws: list[RawRow], is_card: bool) -> StatementTable:
    has_minus = any(raw.amount and raw.amount.value < 0 for raw in raws)
    table = StatementTable()
    before: Decimal | None = None
    for raw in raws:
        balance = None
        if raw.balance is not None and not is_card:
            side = raw.balance_side or raw.balance.side
            balance = -abs(raw.balance.value) if side == "DR" else raw.balance.value
        amount = _signed(raw, is_card, has_minus)
        if amount is None and before is not None and balance is not None:
            amount = abs(raw.amount.value).copy_sign(balance - before)
        text = " ".join(OFFER.sub(" ", " ".join(raw.text)).split())
        if not amount:
            is_line = raw.debit or raw.credit or raw.amount or raw.balance
            if is_line and not OPENING.search(text):
                table.unread += 1
        else:
            table.rows.append(StatementRow(raw.on, text, amount, balance))
        before = balance if balance is not None else None
    table.breaks = _count_breaks(table.rows)
    return table


def settle(raws: list[RawRow], is_card: bool) -> StatementTable:
    """Oldest first. Some banks print the newest first, and the balance settles it when every date is the same."""
    if not raws:
        return StatementTable()
    options = [_in_order(raws, is_card), _in_order(raws[::-1], is_card)]
    if raws[0].on > raws[-1].on:
        options.reverse()
    best = options[0] if options[0].score >= options[1].score else options[1]
    if raws[0].on != raws[-1].on:
        best = options[0]  # the dates are clear
    # A stray line can be out of order, such as a card's fees; days still go up
    if best.breaks or all(row.balance is None for row in best.rows):
        best = replace(best, rows=sorted(best.rows, key=lambda row: row.on))
        best.breaks = _count_breaks(best.rows)
    return best


def read_grid(grid: Iterable[Sequence[str]], is_card: bool) -> StatementTable:
    """A table that already has cells: a CSV or Excel file, or a PDF table with lines around it."""
    columns: Columns | None = None
    raws: list[RawRow] = []
    is_open = False
    for cells in grid:
        cells = [" ".join((cell or "").split()) for cell in cells]
        if found := find_columns(cells):
            columns, is_open = found, False
            continue
        if columns is None:
            continue

        def at(index: int | None, cells: Sequence[str] = cells) -> str:
            return cells[index] if index is not None and index < len(cells) else ""

        text = " ".join(filter(None, (at(index) for index in columns.text)))
        dated = split_date(at(columns.date))
        if dated:
            raws.append(
                RawRow(
                    on=dated[0],
                    text=[text],
                    debit=_not_zero(money(at(columns.debit))),
                    credit=_not_zero(money(at(columns.credit))),
                    amount=_not_zero(money(at(columns.amount))),
                    side=_side(at(columns.side)),
                    balance=money(at(columns.balance)),
                    balance_side=_side(at(columns.balance_side)),
                )
            )
            is_open = True
        elif SECTION.match(text):
            is_open = False
        elif is_open and text and not at(columns.date) and not any(at(index) for index in columns.figures):
            raws[-1].text.append(text)  # the description goes on in the next row
        else:
            is_open = False
    return settle(raws, is_card)


def _not_zero(found: Money | None) -> Money | None:
    return found if found and found.value else None


# ---------- A PDF without lines, read by where the words stand ----------


@dataclass(frozen=True)
class Word:
    text: str
    x0: float
    x1: float
    top: float
    bottom: float

    @property
    def middle(self) -> float:
        return (self.x0 + self.x1) / 2


@dataclass(frozen=True)
class Heading:
    text: str
    x0: float
    x1: float


NEAR = 48.0  # points between a figure and the heading it belongs to
MOST_LINES = 7  # of one description
AFTER_TABLE = re.compile(
    r"^(statement summary|(opening|closing) balance|(grand |sub ?)?total|page\b|end of|this is a|\*|generated|note)",
    re.I,
)


def printed_lines(words: Iterable[Word]) -> list[list[Word]]:
    lines: list[list[Word]] = []
    for word in sorted(words, key=lambda item: (item.top, item.x0)):
        height = word.bottom - word.top
        if lines and abs(lines[-1][0].top - word.top) < height * 0.4:
            lines[-1].append(word)
        else:
            lines.append([word])
    for line in lines:
        line.sort(key=lambda item: item.x0)
    return lines


def _headings(lines: Sequence[Sequence[Word]]) -> list[Heading]:
    """Words that stand together, or above each other, are one heading."""
    result: list[Heading] = []
    for line in lines:
        joined: list[Heading] = []
        for word in line:
            if joined and word.x0 - joined[-1].x1 < (word.bottom - word.top) * 0.45:
                joined[-1] = Heading(f"{joined[-1].text} {word.text}", joined[-1].x0, word.x1)
            else:
                joined.append(Heading(word.text, word.x0, word.x1))
        for item in joined:
            above = next((old for old in result if old.x0 < item.x1 and item.x0 < old.x1), None)
            if above:
                result.remove(above)
                item = Heading(f"{above.text} {item.text}", min(above.x0, item.x0), max(above.x1, item.x1))
            result.append(item)
    return sorted(result, key=lambda item: item.x0)


@dataclass
class _Layout:
    columns: Columns
    headings: list[Heading]

    def figure_at(self, word: Word) -> int | None:
        """The column of a figure. Figures end, start or are centred under their heading."""

        def distance(index: int) -> float:
            heading = self.headings[index]
            middle = (heading.x0 + heading.x1) / 2
            return min(abs(word.x1 - heading.x1), abs(word.x0 - heading.x0), abs(word.middle - middle))

        best = min(self.columns.figures, key=distance)
        return best if distance(best) < NEAR else None

    def is_aside(self, word: Word) -> bool:
        """A number or date under a heading that isn't used, such as reward points or a cheque number."""
        if not any(char.isdigit() for char in word.text):
            return False
        columns = self.columns
        shown = {*columns.text, columns.date, *columns.figures}
        return any(
            # A long description can run into the next column. It starts far to the left of that heading.
            index not in shown and heading.x0 - NEAR < word.x0 < heading.x1 and heading.x0 < word.x1
            for index, heading in enumerate(self.headings)
        )


def _find_layout(lines: Sequence[Sequence[Word]], start: int) -> tuple[_Layout, int] | None:
    """Headings can take up to three lines. A line above them that isn't part of them is left out."""
    for count in (1, 2, 3):
        part = lines[start : start + count]
        if len(part) < count or part[-1][0].top - part[0][0].top > 40:
            return None
        headings = _headings(part)
        if columns := find_columns([item.text for item in headings]):
            if count > 1 and find_columns([item.text for item in _headings(part[1:])]):
                return None
            return _Layout(columns, headings), count
    return None


EXACT = re.compile(r"^[+\-−(]?\s*(?:₹|`|rs\.?|inr)?[+\-−]?\d[\d,]*\.\d{2}\)?(cr|dr|[+\-−])?$", re.I)
BEFORE_FIGURE = {"₹", "`", "RS", "RS.", "INR", "C", "+", "-", "−", "+₹", "-₹"}


def _take_date(line: list[Word], layout: _Layout) -> tuple[date, list[Word]] | None:
    words = list(line)
    edge = layout.headings[layout.columns.date].x1 + 6
    if layout.columns.date > 0 and len(words) > 1 and words[0].text.rstrip(".").isdigit() and len(words[0].text) <= 5:
        numbered = _date_of(words[1:], edge)
        if numbered:
            return numbered
    return _date_of(words, edge)


def _date_of(words: list[Word], edge: float) -> tuple[date, list[Word]] | None:
    if not words or words[0].x0 > edge:
        return None
    for count in range(1, min(4, len(words)) + 1):
        found = split_date(" ".join(word.text for word in words[:count]))
        if found:
            rest = words[count:]
            if found[1]:  # the date and the next word were printed without a space
                last = words[count - 1]
                rest = [replace(last, text=found[1]), *rest]
            return found[0], rest
    return None


def _without_times(words: list[Word]) -> list[Word]:
    """Leaves out the clock and the second date that some banks print next."""
    while words:
        if words[0].text in ("|", ",") or re.fullmatch(r"\|?\d{1,2}:\d{2}(:\d{2})?", words[0].text):
            words = words[1:]
        elif found := _date_of(words, words[0].x0):
            words = found[1]
        else:
            break
    return words


def _read_line(words: list[Word], layout: _Layout, raw: RawRow) -> None:
    columns = layout.columns
    names = {columns.debit: "debit", columns.credit: "credit", columns.amount: "amount", columns.balance: "balance"}
    names.pop(None, None)
    used: set[int] = set()
    for index, word in enumerate(words):
        if not EXACT.match(word.text):
            continue
        column = layout.figure_at(word)
        if column is None:
            continue
        text = word.text
        used.add(index)
        back = index - 1
        while back >= 0 and back not in used and words[back].text.upper() in BEFORE_FIGURE:
            if words[back].text[0] in "+-−":
                text = words[back].text[0] + text
            used.add(back)
            back -= 1
        if index + 1 < len(words) and _side(words[index + 1].text):
            text += f" {words[index + 1].text}"
            used.add(index + 1)
        found = money(text)
        name = names[column]
        setattr(raw, name, found if name == "balance" else _not_zero(found))
    named = [word.text for index, word in enumerate(words) if index not in used and not layout.is_aside(word)]
    raw.text.append(" ".join(named))


def read_words(pages: Iterable[Iterable[Word]], is_card: bool) -> StatementTable:
    layout: _Layout | None = None
    raws: list[RawRow] = []
    for page in pages:
        lines = printed_lines(page)
        is_open, extra, waiting = False, 0, []
        skip = 0
        for index, line in enumerate(lines):
            if skip:
                skip -= 1
                continue
            if found := _find_layout(lines, index):
                layout, count = found
                skip, is_open, waiting = count - 1, False, []
                continue
            if layout is None:
                continue
            dated = _take_date(line, layout)
            if dated:
                raw = RawRow(on=dated[0], text=waiting)
                _read_line(_without_times(dated[1]), layout, raw)
                raws.append(raw)
                is_open, extra, waiting = True, 0, []
                continue
            text = " ".join(word.text for word in line)
            height = line[0].bottom - line[0].top
            above = line[0].top - lines[index - 1][0].top if index else 0
            below = lines[index + 1][0].top - line[0].top if index + 1 < len(lines) else 1000
            in_margin = line[0].x0 <= layout.headings[layout.columns.date].x1 and line[0].x0 < _text_start(layout)
            has_figure = any(EXACT.match(word.text) and layout.figure_at(word) is not None for word in line)
            if in_margin or has_figure or AFTER_TABLE.match(text) or SECTION.match(text):
                is_open, waiting = False, []
            elif above > below * 1.25 and below < height * 2.5:
                waiting.append(text)  # the first line of the next one, whose date stands in the middle
                is_open = False
            elif waiting:
                waiting.append(text)
            elif is_open and extra < MOST_LINES and above < height * 2.5:
                raws[-1].text.append(text)
                extra += 1
            else:
                is_open = False
    return settle(raws, is_card)


def _text_start(layout: _Layout) -> float:
    return layout.headings[layout.columns.text[0]].x0

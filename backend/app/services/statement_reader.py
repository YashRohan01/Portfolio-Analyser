"""Opens a statement file: PDF, Excel or CSV. Its password is used once to open it, and never kept or guessed."""

import csv
import io
import re
import zipfile
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal

import msoffcrypto
import openpyxl
import pdfplumber
import xlrd
from msoffcrypto.exceptions import DecryptionError, InvalidKeyError
from pdfminer.pdfdocument import PDFPasswordIncorrect
from pdfplumber.utils.exceptions import PdfminerException

from app.calculations import card_summary
from app.calculations.card_summary import CardSummary
from app.calculations.statement_table import StatementTable, Word, read_grid, read_words
from app.core.errors import InvalidRequest, PasswordNeeded

LARGEST = 15 * 1024 * 1024
MOST_PAGES = 200
MOST_ROWS = 20_000
MOST_CELLS = 40
LARGEST_UNPACKED = 200 * 1024 * 1024

ASK = "This statement is protected. Enter its password to open it."
WRONG = "This password doesn't open the statement. Check it and try again."
NO_TABLE = (
    "Kosh found no list of transactions in this file. "
    "Download the statement from your bank again, as PDF, Excel or CSV."
)
PICTURE = (
    "This PDF is a scanned picture, so its text can't be read. Download the statement from your bank's website instead."
)
IN_FUTURE = "Every date in this file is in the future. Check that it is a statement."
DAMAGED = "This file can't be opened. It may be damaged, so download it from your bank again."


@dataclass
class ReadStatement:
    table: StatementTable
    text: str  # everything in the file, to find out which account it is for
    is_card: bool
    summary: CardSummary  # empty when it isn't of a card


def read(content: bytes, password: str | None, is_card: bool | None = None) -> ReadStatement:
    """Without `is_card`, the words in the file tell whether it is of a credit card."""
    if len(content) > LARGEST:
        raise InvalidRequest("This file is larger than 15 MB. Download the statement for a shorter period.")
    if not content.strip():
        raise InvalidRequest("This file is empty. Download the statement from your bank again.")
    if b"%PDF-" in content[:1024]:
        found = _read_pdf(content, password, is_card)
    elif content.startswith((b"PK\x03\x04", b"\xd0\xcf\x11\xe0")):
        found = _read_grid(_excel(content, password), is_card)
    else:
        found = max((_read_grid(grid, is_card) for grid in _csv(content)), key=lambda item: item.table.score)
    if not found.table.rows:
        raise InvalidRequest(NO_TABLE)
    return found


def _read_grid(grid: list[list[str]], is_card: bool | None) -> ReadStatement:
    text = "\n".join(" ".join(cell for cell in row if cell) for row in grid)
    is_card = card_summary.is_card(text) if is_card is None else is_card
    return _statement(read_grid(grid, is_card), text, is_card, [card_summary.cells_as_words(grid)])


def _statement(table: StatementTable, text: str, is_card: bool, pages: list[list[Word]]) -> ReadStatement:
    return ReadStatement(table, text, is_card, card_summary.read_summary(pages) if is_card else CardSummary())


# ---------- PDF ----------


def _read_pdf(content: bytes, password: str | None, is_card: bool | None) -> ReadStatement:
    """Read twice, by the lines of the table and by where the words stand. The better one is used."""
    words: list[list[Word]] = []
    grid: list[list[str]] = []
    try:
        with pdfplumber.open(io.BytesIO(content), password=password or "") as pdf:
            if len(pdf.pages) > MOST_PAGES:
                raise InvalidRequest(f"This PDF has more than {MOST_PAGES} pages. Download it for a shorter period.")
            for page in pdf.pages:
                found = page.extract_words(x_tolerance_ratio=0.15)
                words.append([Word(w["text"], w["x0"], w["x1"], w["top"], w["bottom"]) for w in found])
                for table in page.extract_tables():
                    grid += [[cell or "" for cell in row] for row in table]
                page.close()
    except PdfminerException as exc:
        if exc.args and isinstance(exc.args[0], PDFPasswordIncorrect):
            raise PasswordNeeded(WRONG if password else ASK) from exc
        raise InvalidRequest(DAMAGED) from exc
    except InvalidRequest:
        raise
    except Exception as exc:  # a damaged PDF can fail anywhere in the library
        raise InvalidRequest(DAMAGED) from exc
    if not any(words):
        raise InvalidRequest(PICTURE)
    text = "\n".join(" ".join(word.text for word in page) for page in words)
    is_card = card_summary.is_card(text) if is_card is None else is_card
    tables = [read_grid(_whole_rows(grid), is_card), read_words(words, is_card)]
    return _statement(max(tables, key=lambda table: table.score), text, is_card, words)


def _whole_rows(grid: list[list[str]]) -> list[list[str]]:
    """Leaves out rows that hold many transactions in one, where a bank draws lines between the columns only."""
    day = re.compile(r"^\s*\d{1,2}[/.\- ]\w{2,9}[/.\- ]\d{2,4}", re.M)
    return [row for row in grid if not any(len(day.findall(cell)) > 2 for cell in row)]


# ---------- Excel ----------


def _excel(content: bytes, password: str | None) -> list[list[str]]:
    if content.startswith(b"\xd0\xcf\x11\xe0"):
        content = _unlock(content, password)
    try:
        if content.startswith(b"PK"):
            with zipfile.ZipFile(io.BytesIO(content)) as archive:
                if sum(item.file_size for item in archive.infolist()) > LARGEST_UNPACKED:
                    raise InvalidRequest("This file is too large. Download the statement for a shorter period.")
            book = openpyxl.load_workbook(io.BytesIO(content), read_only=True, data_only=True)
            rows = [
                [_cell(value) for value in row]
                for sheet in book.worksheets
                for row in sheet.iter_rows(max_row=MOST_ROWS, max_col=MOST_CELLS, values_only=True)
            ]
            book.close()
            return rows
        book = xlrd.open_workbook(file_contents=content)
        return [
            [_xls_cell(cell, book.datemode) for cell in sheet.row(index)[:MOST_CELLS]]
            for sheet in book.sheets()
            for index in range(min(sheet.nrows, MOST_ROWS))
        ]
    except InvalidRequest:
        raise
    except Exception as exc:  # a damaged file can fail anywhere in the libraries
        raise InvalidRequest(DAMAGED) from exc


def _unlock(content: bytes, password: str | None) -> bytes:
    try:
        file = msoffcrypto.OfficeFile(io.BytesIO(content))
        if not file.is_encrypted():
            return content
    except Exception as exc:
        raise InvalidRequest(DAMAGED) from exc
    if not password:
        raise PasswordNeeded(ASK)
    opened = io.BytesIO()
    try:
        file.load_key(password=password, **({"verify_password": True} if file.format == "ooxml" else {}))
        file.decrypt(opened)
    except (InvalidKeyError, DecryptionError) as exc:
        raise PasswordNeeded(WRONG) from exc
    except Exception as exc:
        raise InvalidRequest(DAMAGED) from exc
    return opened.getvalue()


def _cell(value: object) -> str:
    if value is None:
        return ""
    if isinstance(value, datetime | date):
        return f"{value:%Y-%m-%d}"
    if isinstance(value, int | float) and not isinstance(value, bool):
        return format(Decimal(str(value)).quantize(Decimal("0.01")), "f") if abs(value) < 1e15 else str(value)
    return str(value)


def _xls_cell(cell: xlrd.sheet.Cell, datemode: int) -> str:
    if cell.ctype == xlrd.XL_CELL_DATE:
        return _cell(xlrd.xldate_as_datetime(cell.value, datemode))
    if cell.ctype in (xlrd.XL_CELL_EMPTY, xlrd.XL_CELL_BLANK, xlrd.XL_CELL_ERROR):
        return ""
    return _cell(cell.value)


# ---------- CSV and other text ----------


def _csv(content: bytes) -> list[list[list[str]]]:
    """Banks separate the cells with commas, tabs and other signs, so each is tried."""
    if content.startswith((b"\xff\xfe", b"\xfe\xff")):
        text = content.decode("utf-16", errors="replace")
    else:
        try:
            text = content.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = content.decode("cp1252", errors="replace")
    lines = text.replace("\0", "").splitlines()[:MOST_ROWS]
    csv.field_size_limit(1_000_000)
    try:
        return [[row[:MOST_CELLS] for row in csv.reader(lines, delimiter=sign)] for sign in ",\t;|~"]
    except csv.Error as exc:
        raise InvalidRequest(NO_TABLE) from exc

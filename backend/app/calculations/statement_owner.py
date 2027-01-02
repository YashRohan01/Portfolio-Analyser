"""Finds whose statement a file is: the bank, and the last digits of the account. No files or database here.

Other banks are named in the list of payments too, so what stands above that list counts most.
"""

import re

from app.calculations.banks import BANKS, find_bank

LIST_STARTS = re.compile(r"\b(narration|particulars|(transaction )?description|transaction (details|remarks))\b", re.I)
IFSC = re.compile(r"\bIFSC?\b[^A-Za-z0-9]*(?:code)?[^A-Za-z0-9]*([A-Z]{4})0[A-Z0-9]{6}\b", re.I)
IN_FULL = re.compile(r"((?:[A-Za-z&]+ ){0,4}(?:bank|india|card)s?)[ ,]*(?:limited|ltd)\b", re.I)
WEBSITE = re.compile(r"\b(?:www\.|@)([a-z0-9\-]+(?:\.[a-z]+)+)", re.I)
# In groups of four as on a card, or in one piece. What follows it, such as a date, isn't part of it.
NUMBER = re.compile(
    r"\b(?:account|a/?c|card)\s*(?:number|no|num)\b[\s.:#\-]*"
    r"((?:[\dx*]{4}[ \-]){2,4}[\dx*]{2,4}|[\dx*]{6,40})(?![\dx*])",
    re.I,
)
LAST4 = re.compile(r"\d{4}$")
BY_IFSC = {bank.ifsc: bank.name for bank in BANKS if bank.ifsc}


def _apart(name: str) -> str:
    """The words of an address or a file name, such as "hdfcbank.com"."""
    return re.sub(r"bank", " bank ", re.sub(r"[_\-.\d]+", " ", name), flags=re.I)


def _head(text: str) -> str:
    start = LIST_STARTS.search(text)
    return text[: start.start()] if start else text[:1500]


def bank_of(text: str, file_name: str) -> str | None:
    head = _head(text)
    if (code := IFSC.search(text)) and (bank := BY_IFSC.get(code[1].upper())):
        return bank
    if bank := find_bank(head):
        return bank
    named = [found[1] for found in IN_FULL.finditer(text)]
    named += [_apart(found[1]) for found in WEBSITE.finditer(text)]
    return next(filter(None, map(find_bank, [*named, _apart(file_name)])), None)


def last4_of(text: str) -> str | None:
    """The end of the number that the file says it is for."""
    for part in (_head(text), text):
        for found in NUMBER.finditer(part):
            if end := LAST4.search(found[1]):
                return end[0]
    return None

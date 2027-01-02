"""Banks that people in India have accounts and cards at.

`accounts.bank` holds one of these names, or what the user typed for a bank that isn't here. The app finds the logo by
the name, so the drop-down in frontend/src/lib/banks.ts has the same names. A test compares the two.
"""

import re
from dataclasses import dataclass


@dataclass(frozen=True)
class Bank:
    name: str
    ifsc: str | None  # how its IFSC codes start; empty for a card company without branches
    words: str  # a pattern for how it is written elsewhere, in any case


# A name that is part of another one comes after it
BANKS = (
    Bank("HDFC Bank", "HDFC", r"\bhdfc\b"),
    Bank("State Bank of India", "SBIN", r"\b(sbi|state bank of india)\b"),
    Bank("ICICI Bank", "ICIC", r"\bicici\b"),
    Bank("Axis Bank", "UTIB", r"\baxis\b"),
    Bank("Kotak Mahindra Bank", "KKBK", r"\bkotak\b"),
    Bank("IDFC First Bank", "IDFB", r"\bidfc\b"),
    Bank("IndusInd Bank", "INDB", r"\bindusind\b"),
    Bank("Yes Bank", "YESB", r"\byes bank\b"),
    Bank("Punjab National Bank", "PUNB", r"\b(pnb|punjab national bank)\b"),
    Bank("Bank of Baroda", "BARB", r"\bbank of baroda\b|\bbobcard\b"),
    Bank("Canara Bank", "CNRB", r"\bcanara\b"),
    Bank("Union Bank of India", "UBIN", r"\bunion bank\b"),
    Bank("Bank of India", "BKID", r"(?<!state )(?<!union )(?<!central )\bbank of india\b"),
    Bank("Indian Bank", "IDIB", r"(?<!south )\bindian bank\b"),
    Bank("Indian Overseas Bank", "IOBA", r"\bindian overseas bank\b"),
    Bank("Central Bank of India", "CBIN", r"\bcentral bank of india\b"),
    Bank("Bank of Maharashtra", "MAHB", r"\bbank of maharashtra\b"),
    Bank("UCO Bank", "UCBA", r"\buco bank\b"),
    Bank("Punjab & Sind Bank", "PSIB", r"\bpunjab (and|&) sind\b"),
    Bank("IDBI Bank", "IBKL", r"\bidbi\b"),
    Bank("Federal Bank", "FDRL", r"\bfederal bank\b"),
    Bank("South Indian Bank", "SIBL", r"\bsouth indian bank\b"),
    Bank("Karur Vysya Bank", "KVBL", r"\bkarur vysya\b"),
    Bank("Karnataka Bank", "KARB", r"\bkarnataka bank\b"),
    Bank("City Union Bank", "CIUB", r"\bcity union\b"),
    Bank("CSB Bank", "CSBK", r"\bcsb bank\b"),
    Bank("DCB Bank", "DCBL", r"\bdcb bank\b"),
    Bank("RBL Bank", "RATN", r"\brbl\b"),
    Bank("Tamilnad Mercantile Bank", "TMBL", r"\btamilnad mercantile\b"),
    Bank("Dhanlaxmi Bank", "DLXB", r"\b(dhanlaxmi|dhanalakshmi)\b"),
    Bank("Jammu & Kashmir Bank", "JAKA", r"\bjammu (and|&) kashmir bank\b|\bj&k bank\b"),
    Bank("Bandhan Bank", "BDBL", r"\bbandhan\b"),
    Bank("AU Small Finance Bank", "AUBL", r"\bau small\b"),
    Bank("Equitas Small Finance Bank", "ESFB", r"\bequitas\b"),
    Bank("Ujjivan Small Finance Bank", "UJVN", r"\bujjivan\b"),
    Bank("ESAF Small Finance Bank", "ESMF", r"\besaf\b"),
    Bank("Jana Small Finance Bank", "JSFB", r"\bjana small\b"),
    Bank("Suryoday Small Finance Bank", "SURY", r"\bsuryoday\b"),
    Bank("Utkarsh Small Finance Bank", "UTKS", r"\butkarsh\b"),
    Bank("Unity Small Finance Bank", "UNBA", r"\bunity small\b"),
    Bank("Paytm Payments Bank", "PYTM", r"\bpaytm payments\b"),
    Bank("India Post Payments Bank", "IPOS", r"\bindia post\b"),
    Bank("Standard Chartered Bank", "SCBL", r"\bstandard chartered\b"),
    Bank("Citibank", "CITI", r"\bcitibank\b"),
    Bank("Deutsche Bank", "DEUT", r"\bdeutsche bank\b"),
    Bank("DBS Bank", "DBSS", r"\bdbs\b"),
    Bank("HSBC", "HSBC", r"\bhsbc\b"),
    Bank("American Express", None, r"\b(american express|amex)\b"),
)


def find_bank(text: str) -> str | None:
    """The bank that a short text names, such as "SBI Card". A text that names several answers with the first one."""
    found = [(match.start(), bank.name) for bank in BANKS if (match := re.search(bank.words, text, re.I))]
    return min(found, key=lambda item: item[0])[1] if found else None

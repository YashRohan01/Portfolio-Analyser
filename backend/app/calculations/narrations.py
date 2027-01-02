"""Finds who was paid in the text a bank prints, such as "UPI-SWIGGY-SWIGGY@YBL-YESB0000001-4001-DINNER".

Every bank packs the same things in another order: how it was paid, a reference, the payee, a UPI ID, a bank and
sometimes the user's own note. What is recognised as one of the others is left out, and the payee is what remains.
"""

import re
from collections.abc import Iterable
from dataclasses import dataclass

from app.calculations.payees import longest_match, plain

UPI = "UPI"
BANK = "BANK"  # NEFT, IMPS, RTGS and transfers within a bank
MANDATE = "MANDATE"  # what is taken by itself, such as an EMI or a SIP
ATM = "ATM"
CARD = "CARD"
INTEREST = "INTEREST"
CHARGE = "CHARGE"

CHANNELS = (
    (UPI, re.compile(r"\bUPI\b", re.I)),
    (MANDATE, re.compile(r"\b(ACH|NACH|ECS|SI|MANDATE|STANDING INSTRUCTION|AUTOPAY)\b", re.I)),
    (ATM, re.compile(r"\b(ATM|ATW|NWD|EAW|AWB|ATM WDL|CASH WDL|CASH WITHDRAWAL|WDL TFR)\b", re.I)),
    (BANK, re.compile(r"\b(NEFT|IMPS|RTGS|MMT|FT|TPT|INF|INFT|IFT|NETBANKING)\b", re.I)),
    (INTEREST, re.compile(r"\bINT(EREST)?\.? ?(PD|PAID|CR|CREDIT|CREDITED|EARNED)?\b", re.I)),
    (CHARGE, re.compile(r"\b(CHRGS?|CHGS?|CHARGES?|FEES?|I?GST|CGST|SGST|PENALTY|AMC)\b", re.I)),
    (CARD, re.compile(r"\b(POS|ECOM|PUR|PURCHASE|VPS|IPS|DEBIT CARD)\b", re.I)),
)  # fmt: skip


def _set(text: str) -> frozenset[str]:
    return frozenset(text.split())


# Words that say how something was paid, never to whom
NOISE = _set("""
    upi dr cr p2m p2a p2p p2v neft imps rtgs ach nach ecs si mmt ft tpt inf inft ift bil onl bpay billpay pos ecom pur
    purchase vps ips me dc atm atw nwd eaw awb wdl txn tran ref no refno rrn utr to by from for transfer trf trfr tfr
    payment pay paid pmt via using phone through sent received recd collect request mandate autopay execution ob ib mb
    netbanking internet mobile banking online debit credit card ddr d c in out oth others na null none tp cash
    order ph phonepe gpay paytmqr bharatpe bbps chq cheque clg clearing micr cts inb cms
""")
GATEWAYS = {
    "payu", "pyu", "pyu in", "raz", "rzp", "razorpay", "razorpay software", "ccavenue", "ccav", "billdesk", "bdsk",
    "cashfree", "cas", "easebuzz", "instamojo", "paytm", "ptm", "phonepe", "gpay", "google pay", "bharatpe",
    "pine labs", "juspay", "ind",
}  # fmt: skip
BANK_CODES = _set("""
    hdfc icic sbin utib kkbk yesb idfb indb punb barb cnrb ubin ioba idib bkid cbin fdrl ratn aubl airp pytm jiop
    psib ucba mahb kvbl karb sibl csbk tmbl dbss citi scbl hsbc bdbl esfb usfb ujvn jsfb nspb fino
""")
CITIES = _set("""
    bangalore bengaluru mumbai delhi gurgaon gurugram noida hyderabad chennai pune kolkata ahmedabad jaipur kochi
    chandigarh lucknow indore thane coimbatore nagpur bhopal goa mysore mysuru
""")

IFSC = re.compile(r"^[A-Z]{4}0[A-Z0-9]{6}$", re.I)
UPI_ID = re.compile(r"([\w.]+)@([a-z][a-z0-9.]*)", re.I)
MASKED = re.compile(r"\d{0,6}[Xx*]{2,}[\dXx*]*\d{2,4}")
ENDING = re.compile(r"\s+(private|pvt|limited|ltd|llp|inc)\.?$", re.I)
# Written by the payment app, not by the user
APP_NOTE = re.compile(r"\b(paid via|payment from|sent using|pay(ment)? via) \w+", re.I)
SMALL = {"of", "and", "the", "for", "in", "at", "on"}


@dataclass(frozen=True)
class Narration:
    payee: str  # empty when the text names nobody
    channel: str | None
    note: str  # what else was written, such as "dinner"


def _is_reference(word: str) -> bool:
    digits = sum(char.isdigit() for char in word)
    return digits >= 5 or bool(IFSC.match(word) or MASKED.fullmatch(word)) or (digits > 0 and digits * 2 >= len(word))


def _clean(field: str) -> str:
    """The words of one field that could be a name."""
    words = [word for word in re.split(r"[\s,;()#]+", field) if word and not _is_reference(word)]
    while words and (plain(words[0]) in NOISE or not plain(words[0])):
        words.pop(0)
    while words and (plain(words[-1]) in NOISE or not plain(words[-1])):
        words.pop()
    text = " ".join(words).strip(" .-_&")
    while (shorter := ENDING.sub("", text)) != text:
        text = shorter
    return text


def _is_bank(field: str) -> bool:
    key = plain(field)
    return key in BANK_CODES or bool(re.search(r"\bbank( of \w+)?( ltd| limited)?$", key))


def _fields(text: str) -> list[str]:
    text = MASKED.sub(" ", text)
    if text.count("/") >= 2:
        parts = re.split(r"[/|*:]", text)
        # "TO TRANSFER-UPI/DR/..." has the way it was paid before the first slash
        return [*re.split(r"-", parts[0]), *parts[1:]]
    if text.count("-") >= 2:
        return re.split(r"[-|*:/]", text)
    return re.split(r"[|*:/]|\s-\s?|-\s", text)


def tidy(name: str) -> str:
    """ "RAHUL SHARMA" as "Rahul Sharma". A name that isn't all capitals is left as it is."""
    if name != name.upper():
        return name

    def word(index: int, text: str) -> str:
        if text.lower() in SMALL and index:
            return text.lower()
        is_short_form = len(text) <= 2 or not re.search(r"[AEIOUY]", text)
        return text if is_short_form else text[0] + text[1:].lower()

    return " ".join(word(index, text) for index, text in enumerate(name.split()))


def read_narration(text: str, known: dict[str, str] | None = None) -> Narration:
    """`known` holds names in plain words with how to write them, such as the merchants the app knows."""
    known = known or {}
    channel = next((name for name, pattern in CHANNELS if pattern.search(text)), None)
    text = APP_NOTE.sub(" ", text)
    ids = [match.group(1) for match in UPI_ID.finditer(text)]
    parts = [field for field in _fields(UPI_ID.sub(" ", text)) if not _is_bank(field)]
    fields = [field for field in map(_clean, parts) if re.search(r"[^\W\d_]", field) and not _is_bank(field)]
    fields = [field for field in fields if plain(field) not in GATEWAYS]
    fields = [field for field in fields if len(field) > 2] or fields

    handles = [plain(re.sub(r"[\d._\-]+", " ", name)) for name in ids]
    for candidate in (fields[0] if fields else "", *handles, *fields[1:2]):
        if found := _known(plain(candidate), known):
            return Narration(found, channel, " ".join(fields[1:]))
    if channel == ATM:
        return Narration("ATM", ATM, "")
    if channel == INTEREST:
        return Narration("Interest", INTEREST, "")
    if channel == CHARGE:
        return Narration("Bank charges", CHARGE, "")
    if fields:
        return Narration(tidy(_without_place(fields[0]))[:200], channel, " ".join(fields[1:]))
    name = next((handle for handle in handles if len(handle) > 2), ids[0] if ids else "")
    return Narration(tidy(name.upper()) if ids else "", channel, "")


def _known(key: str, known: dict[str, str]) -> str | None:
    found = longest_match(key, known)
    return known[found] if found else None


def _without_place(name: str) -> str:
    """Cards print where a shop is after its name: "SRI KRISHNA CAFE BANGALORE IN"."""
    words = name.split()
    if len(words) > 1 and words[-1].lower() in ("in", "ind"):
        words.pop()
    if len(words) > 1 and words[-1].lower() in CITIES:
        words.pop()
    return " ".join(words)


# ---------- Money between the user's own accounts ----------

CARD_BILL = re.compile(
    r"\b(credit ?card|cc ?(bill|payment|pymt)|card (bill|payment)|cred|cred club|visa bill|autopay cc)\b", re.I
)
REPAID = re.compile(r"\b(payment|pymt|autopay|bbps|neft|imps|rtgs|upi|netbanking|thank you)\b", re.I)
# The number of a bill payment through Bharat Connect: two letters, 01, the year and day, then 12 signs
BILL_NUMBER = re.compile(r"^[A-Z]{2}01\d{4}[A-Z0-9]{12}\b")
GIVEN_BACK = re.compile(r"\b(refund|reversal|reversed|cashback|cash back|chargeback|credit adj)\b", re.I)


def is_card_bill(text: str) -> bool:
    """On a bank statement: paying a credit card."""
    return bool(CARD_BILL.search(APP_NOTE.sub(" ", text)))


def is_repayment(text: str) -> bool:
    """On a card statement, for money that came in: a bill that was paid rather than a refund."""
    return bool(REPAID.search(text) or BILL_NUMBER.match(text)) and not GIVEN_BACK.search(text)


def names_account(text: str, last4: str | None, upi_ids: Iterable[str]) -> bool:
    """Whether the text names an account, by its UPI ID or by a number such as XX1234."""
    lower = text.lower()
    if any(re.search(rf"(?<![\w.\-]){re.escape(upi_id.lower())}(?![\w.])", lower) for upi_id in upi_ids):
        return True
    return bool(last4) and bool(re.search(rf"[x*]+-?{last4}(?!\d)", lower))


def mentions(text: str, last4: str) -> bool:
    """Whether a statement has a long number that ends in these digits, printed whole or with X in it."""
    return bool(re.search(rf"[\dx*][\dx*\- ]{{3,}}{last4}(?!\d)", text, re.I))

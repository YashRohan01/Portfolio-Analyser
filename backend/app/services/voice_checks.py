"""Fixed rules that check what the AI made of the words. No AI here, and nothing is invented:
a detail that isn't in the words is left empty or pointed out."""

import re
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal
from difflib import SequenceMatcher

from app.calculations.banks import find_bank
from app.calculations.payees import plain
from app.calculations.spoken_numbers import spoken_numbers
from app.schemas.voice import Heard, Highlight, VoiceDraft

MAX_AMOUNT = Decimal(10) ** 13
TYPE_WORDS = {
    "SAVINGS": "savings",
    "SALARY": "salary",
    "CURRENT": "current",
    "CREDIT_CARD": "credit card",
    "WALLET": "wallet upi",
    "CASH": "cash",
}
# Words that don't tell one account from another
FILLER = {"account", "accounts", "my", "the", "bank", "from", "to", "in", "into", "using", "with", "of", "a", "and"}
DATE_WORDS = re.compile(
    r"\b(today|yesterday|tomorrow|morning|evening|night|noon|ago|last|previous|past|week|month|date|"
    r"(mon|tues|wednes|thurs|fri|satur|sun)day|jan\w*|feb\w*|march|april|may|june|july|august|sept\w*|oct\w*|nov\w*|dec\w*|"
    r"\d+(st|nd|rd|th)|first|second|third|\w+th)\b"
)


INCOME_WORDS = re.compile(r"\b(cashback|refund(ed)?|received|got|credited|salary|interest|dividend)\b")
WITHDRAWAL = re.compile(r"\b(atm|withdr[ae]w\w*)\b")
ARTICLE = re.compile(r"^(the|a|an|my|our) (?=[a-z])")  # "the maid", but not "The Bombay Canteen"


@dataclass(frozen=True)
class SpokenAccount:
    id: int
    name: str
    type: str
    bank: str | None
    last4: str | None


@dataclass(frozen=True)
class Situation:
    """What is known before anyone speaks."""

    kind: str  # the button that was pressed, or the most likely one
    accounts: Sequence[SpokenAccount]  # the open ones
    page_account_id: int | None  # when the button is on the page of an account
    last_account_id: int | None
    today: date
    has_button: bool = True  # False when one button is for every type, so there is nothing to disagree with


def was_said(word: str, transcript: str) -> bool:
    """Speech to text spells names in its own way, so a near miss counts, and so does "H D F C".

    A part of a longer word doesn't: "cashback" says nothing about the cash account.
    """
    words = transcript.split()
    if word in words:
        return True
    if len(word) < 4 or word.isdigit():  # too short to tell apart by a near miss
        return False
    ends = range(1, len(words) + 1)
    if any("".join(words[start:end]) == word for end in ends for start in range(max(0, end - len(word)), end)):
        return True
    return any(SequenceMatcher(None, word, other).ratio() >= 0.75 for other in words)


def _words(account: SpokenAccount) -> set[str]:
    text = f"{account.name} {account.bank or ''} {TYPE_WORDS[account.type]} {account.last4 or ''}"
    return set(plain(text).split()) - FILLER


def matching(said: set[str], accounts: Sequence[SpokenAccount]) -> list[SpokenAccount]:
    """The accounts that fit the words best. More than one means it isn't clear which."""
    exact = [item for item in accounts if set(plain(item.name).split()) - FILLER == said]
    if exact:
        return exact
    scores = {item.id: len(said & _words(item)) for item in accounts}
    best = max(scores.values(), default=0)
    return [item for item in accounts if best and scores[item.id] == best]


CARD = "CREDIT_CARD"
KINDS = {"credit", "debit", "card", "cards", "savings", "saving", "salary", "current", "wallet", "upi", "cash"}
NOT_A_CARD = {"debit", "savings", "saving", "salary", "current", "wallet", "cash"}


def _kind_beside(named: set[str], transcript: str) -> set[str]:
    """ "Credit card" in "my Kotak credit card" or "the credit card of Kotak", when only "Kotak" was passed on."""
    tokens = transcript.split()
    at = [place for place, token in enumerate(tokens) if token in named]
    if named & KINDS or len({tokens[place] for place in at}) != len(at):
        return set()  # said with it, or named twice, so the words may belong to the other one
    found = set()
    for place in at:
        for token in tokens[place + 1 : place + 5]:
            if token not in KINDS | named | {"bank", "mahindra"}:
                break
            found |= {token} & KINDS
        before = " ".join(tokens[max(0, place - 4) : place])
        if match := re.search(r"\b(credit|debit)? ?card of( my| the)?$", before):
            found |= {"card", *filter(None, [match[1]])}
    return found


def _is_known_as(word: str, account: SpokenAccount) -> bool:
    words = set(plain(f"{account.name} {account.bank or ''} {account.last4 or ''}").split()) - FILLER - KINDS
    return word in words or (
        len(word) >= 4 and any(SequenceMatcher(None, word, other).ratio() >= 0.8 for other in words)
    )


def named_accounts(said: set[str], accounts: Sequence[SpokenAccount]) -> list[SpokenAccount]:
    """The accounts somebody can mean. "Kotak credit card" is never the savings account at Kotak, nor another bank's
    card. Names are heard loosely, so "Kodak" is Kotak."""
    exact = [item for item in accounts if set(plain(item.name).split()) - FILLER == said]
    if exact:
        return exact
    is_credit = "credit" in said
    cards = [item for item in accounts if item.type == CARD]
    others = [item for item in accounts if item.type != CARD]
    names = said - KINDS
    bank = find_bank(" ".join(sorted(names)))
    if not names:
        if "debit" in said:
            return others
        return matching(said, cards if is_credit else accounts)

    def fits(pool: Sequence[SpokenAccount]) -> list[SpokenAccount]:
        scores = {item.id: sum(_is_known_as(word, item) for word in names) for item in pool}
        scores |= {item.id: max(scores[item.id], 1) for item in pool if bank and item.bank == bank}
        best = max(scores.values(), default=0)
        found = [item for item in pool if best and scores[item.id] == best]
        kinds = (said & KINDS) - {"debit", "card", "credit"}
        return matching(kinds, found) or found if kinds and len(found) > 1 else found

    if is_credit:
        return fits(cards)
    if said & NOT_A_CARD:
        return fits(others)
    if said & {"card", "cards"}:
        return fits(cards) or fits(others)  # most people call only a credit card "my card"
    return fits(accounts)


def account_said(said: str | None, transcript: str, accounts: Sequence[SpokenAccount]) -> tuple[int | None, str | None]:
    """The account that was named, and what to point out about it. (None, None) means none was named."""
    named = set(plain(said).split()) - FILLER
    if not named:
        return None, None
    heard = {word for word in named if was_said(word, transcript)}
    found = named_accounts(heard | _kind_beside(heard, transcript), accounts) if heard else []
    if len(found) == 1:
        return found[0].id, None
    if found:
        return None, f"More than one account fits: {' or '.join(item.name for item in found[:3])}. Choose one."
    if not heard:
        return None, None  # it wasn't in the words after all
    return None, f"You have no open account called {said}. Choose one."


def _amount(heard: Heard, transcript: str) -> tuple[Decimal | None, str | None]:
    said = spoken_numbers(transcript)
    if heard.amount is None or not said:
        return None, "No amount was heard. Type it."
    amount = Decimal(str(heard.amount)).quantize(Decimal("0.01"))
    if not 0 < amount < MAX_AMOUNT:
        return None, "No amount was heard. Type it."
    return amount, None if amount in said else "Check the amount. It isn't the same as the number that was heard."


def _date(heard: Heard, transcript: str, now: date, whole: str) -> tuple[date, str | None]:
    words = f" {transcript} "
    if " day before yesterday " in words:
        return now - timedelta(days=2), None
    if " yesterday " in words:
        return now - timedelta(days=1), None
    if not heard.date or not DATE_WORDS.search(whole):
        return now, None
    try:
        on = date.fromisoformat(heard.date)
    except ValueError:
        return now, "The date wasn't clear. Check it."
    if on > now:
        return now, "That day hasn't come yet, so this is today. Check it."
    return on, None


def _payee(heard: Heard, transcript: str) -> tuple[str | None, str | None]:
    payee = (heard.payee or "").strip()[:200]
    if not plain(payee):
        return None, "Who was it? You can also leave this empty."
    words = plain(payee).split()
    if any(was_said(word, transcript) for word in [*words, "".join(words)]):
        return ARTICLE.sub("", payee), None
    return None, "The name wasn't clear. Type it."


def _kind_said(
    heard: Heard, transcript: str, now: Situation, account_id: int | None, to_account_id: int | None
) -> str | None:
    """What the words say it was, when that isn't the button that was pressed.

    A transfer goes to one of the user's own accounts. Without one, or with both accounts named, the button is right.
    """
    if heard.kind in (None, now.kind):
        return None
    has_both = None not in (account_id, to_account_id) and account_id != to_account_id
    if now.kind == "INCOME" and heard.kind == "EXPENSE" and INCOME_WORDS.search(transcript):
        return None
    if heard.kind == "TRANSFER":
        is_right = has_both or (now.kind == "EXPENSE" and to_account_id is not None)
    else:
        is_right = now.kind != "TRANSFER" or not has_both
    return heard.kind if is_right else None


INTO, OUT_OF = r"into|onto|to", r"from|out of"


def _comes_after(words: str, transcript: str, account: SpokenAccount) -> bool:
    """Whether the account was said right after one of the words, as in "from my HDFC"."""
    found = re.findall(rf"\b(?:{words}) (?:my |the |our )?(\w+)", transcript)
    return any(word in _words(account) for word in found)


def _is_turned_round(transcript: str, source: SpokenAccount, target: SpokenAccount) -> bool:
    """The words "from" and "into" settle which way a transfer went, whatever the AI made of it."""
    into_source = _comes_after(INTO, transcript, source) and not _comes_after(OUT_OF, transcript, source)
    from_target = _comes_after(OUT_OF, transcript, target) and not _comes_after(INTO, transcript, target)
    return into_source or from_target


def _other_account(transcript: str, account_id: int, accounts: Sequence[SpokenAccount]) -> int | None:
    """The one other account in the words of a transfer, when the AI only found where the money came from."""
    [known] = [item for item in accounts if item.id == account_id]
    said = set(transcript.split()) - FILLER - _words(known)
    found = matching(said, [item for item in accounts if item.id != account_id])
    return found[0].id if len(found) == 1 else None


def _note(heard: Heard, transcript: str) -> str | None:
    words = plain(heard.note).split()
    said = sum(was_said(word, transcript) for word in words)
    return heard.note.strip()[:200] if words and said * 2 >= len(words) else None


def _account(said: str | None, words: str, whole: str, accounts: Sequence[SpokenAccount]):
    """Looked for in its own part first, because that says best what kind of account it is."""
    found = account_said(said, words, accounts)
    return found if found != (None, None) else account_said(said, whole, accounts)


def check(heard: Heard, transcript: str, now: Situation, whole: str | None = None) -> VoiceDraft:
    """`whole` is all that was said, when the transcript is only the part about this one."""
    words = plain(transcript)
    everything = plain(whole or transcript)
    amount, amount_text = _amount(heard, transcript)
    entry_date, date_text = _date(heard, words, now.today, everything)
    payee, payee_text = _payee(heard, words)
    # An ATM gives cash, also when nobody says so
    about_accounts = f"{words} cash" if WITHDRAWAL.search(words) else words
    account_id, account_text = _account(heard.account, about_accounts, everything, now.accounts)
    to_account_id, to_text = _account(heard.to_account, about_accounts, everything, now.accounts)
    kind_said = _kind_said(heard, words, now, account_id, to_account_id)
    if (kind_said or now.kind) == "TRANSFER" and account_id is not None and to_account_id is None and to_text is None:
        to_account_id = _other_account(about_accounts, account_id, now.accounts)
        to_text = to_account_id and "Check that this is where the money went."

    known = {item.id: item for item in now.accounts}
    kind = kind_said or now.kind
    both = kind == "TRANSFER" and account_id and to_account_id
    if both and _is_turned_round(words, known[account_id], known[to_account_id]):
        account_id, to_account_id = to_account_id, account_id
    if kind == "INCOME" and account_id and _comes_after(OUT_OF, words, known[account_id]):
        account_id = None  # "50 from Paytm" says who paid, not where it went

    if account_id is None and account_text is None:
        if now.page_account_id is not None and now.page_account_id != to_account_id:
            account_id = now.page_account_id
        elif now.last_account_id is not None and now.last_account_id != to_account_id:
            account_id = now.last_account_id
            account_text = "No account was named, so this is the one you used last."
        else:
            account_text = "No account was named. Choose one."
    if to_account_id is not None and to_account_id == account_id:
        to_account_id = None
    if to_account_id is None and to_text is None:
        to_text = "Choose the account the money went to."

    texts = {
        "amount": amount_text,
        "account_id": account_text,
        "to_account_id": to_text,
        "entry_date": date_text,
        "payee": payee_text,
    }
    return VoiceDraft(
        transcript=transcript,
        kind=now.kind if now.has_button else kind,
        kind_said=kind_said if now.has_button else None,
        amount=amount,
        account_id=account_id,
        to_account_id=to_account_id,
        entry_date=entry_date,
        payee=payee,
        note=_note(heard, words),
        highlights=[Highlight(field=field, text=text) for field, text in texts.items() if text],
    )


def check_each(found: Sequence[tuple[str | None, Heard]], text: str, now: Situation) -> list[VoiceDraft]:
    """Several transactions of one message, each with the words that are about it.

    "I paid these from my Kotak card: 450 to Swiggy, 200 to Uber" names the account once, for all of them.
    """
    low = text.casefold()
    parts = [(words or "").strip() for words, _ in found]
    parts = [words if words and words.casefold() in low else "" for words in parts]
    shared = text
    for words in parts:
        if words:
            shared = re.sub(re.escape(words), " ", shared, count=1, flags=re.IGNORECASE)
    named = {plain(heard.account): heard.account for _, heard in found if heard.account}
    for_all = [name for words, name in named.items() if words in plain(shared)] if len(named) == 1 else []
    last = for_all[0] if for_all else None
    drafts = []
    for words, (_, heard) in zip(parts, found, strict=True):
        is_carried = heard.account is None and heard.kind != "TRANSFER" and last is not None
        if is_carried:
            heard = heard.model_copy(update={"account": last})
        last = heard.account or last
        own = f"{shared} {words}" if words and len(found) > 1 else text
        draft = check(heard, own, now, text)
        draft.transcript = words or text
        if is_carried and not for_all and draft.account_id is not None:
            note = Highlight(field="account_id", text="No account was named for this one, so it is the one before.")
            draft.highlights = [item for item in draft.highlights if item.field != "account_id"] + [note]
        drafts.append(draft)
    return drafts

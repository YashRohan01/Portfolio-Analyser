"""What the user gets to check for each thing they asked for in the chat. Fixed rules, no AI, and nothing is saved."""

import math
import re
from collections.abc import Callable, Sequence
from datetime import date
from decimal import Decimal
from functools import cached_property
from urllib.parse import quote

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.calculations.banks import find_bank
from app.calculations.payees import plain
from app.calculations.schedule import DayRule
from app.calculations.spoken_numbers import spoken_numbers
from app.models import Goals, Investments, Loans
from app.schemas.chat import (
    DeletePart,
    FormPart,
    FoundThing,
    HeardAsk,
    InvestmentPart,
    MoneyPart,
    OpenPart,
    Part,
    PaymentsPart,
    SeveralMoneyPart,
    StepPart,
    TextPart,
    Thing,
    Values,
)
from app.schemas.entries import EntryOut
from app.schemas.ids import RowId
from app.schemas.narrowing import Narrowing
from app.schemas.payment_changes import ChangedPayment
from app.schemas.schedule import EARLIEST, LATEST
from app.schemas.spoken_investments import InvestmentDraft, InvestmentDraftOut
from app.schemas.voice import Heard, VoiceDraft, VoiceDraftOut
from app.services import (
    balance_service,
    category_service,
    entry_service,
    loan_service,
    payment_change_service,
    spoken_asset_service,
)
from app.services.chat_names import fitting
from app.services.investment_types import TYPES
from app.services.payment_change_service import CantBe, Payment, Wanted
from app.services.voice_checks import FILLER, Situation, SpokenAccount, account_said, check, named_accounts
from app.utils.money import rupees

CAN_DO = (
    "I can add, change or delete SIPs, recurring payments, transactions, accounts, loans, deposits, goals, categories "
    "and rules, and open any page. Try “Increase all my mutual fund SIPs by 500 rupees”."
)
PAGES = {
    "DASHBOARD": ("the dashboard", "/"),
    "WEALTH": ("Wealth", "/wealth"),
    "GOALS": ("Goals", "/goals"),
    "SPENDING": ("Spending", "/spending"),
    "ACCOUNTS": ("Accounts", "/accounts"),
    "RECURRING": ("Recurring", "/recurring"),
    "STATEMENTS": ("Statements", "/statements"),
    "CATEGORIES": ("Categories", "/rules"),
    "PORTFOLIO": ("My portfolio", "/portfolio"),
    "SIPS": ("SIPs", "/portfolio?tab=sips"),
    "FUNDS": ("Mutual funds", "/funds"),
    "STOCKS": ("Stocks and ETFs", "/stocks"),
    "ASSETS": ("Other assets", "/assets"),
    "FAMILY": ("Family portfolio", "/family"),
    "ANALYSIS": ("Holdings analysis", "/analysis"),
    "TRANSACTIONS": ("Transactions", "/transactions"),
    "ACTIVITY": ("Activity", "/activity"),
    "SETTINGS": ("Settings", "/account"),
}
# Done on their own page, with what to say about it
ON_ITS_PAGE: dict[str, tuple[str, str]] = {
    "TRADE": ("Purchases and sales are changed and deleted in the menu at the end of their row.", "TRANSACTIONS"),
    "HOLDING": ("Everything you own is listed there. Each row has a menu at its end.", "PORTFOLIO"),
    "CATEGORY": ("Categories are changed and hidden there.", "CATEGORIES"),
    "RULE": ("Your rules are changed and deleted there.", "CATEGORIES"),
    "STATEMENT": ("Statements are files, so they are added there.", "STATEMENTS"),
    "FAMILY": ("Who sees what is decided by you, there.", "FAMILY"),
    "SETTINGS": ("Your name, password and devices are there.", "SETTINGS"),
}
WORDS = {"ASSET": "investment", "ACCOUNT": "account", "LOAN": "loan", "GOAL": "goal", "CATEGORY": "category"}
STATUS = {"PAUSE": "PAUSED", "RESUME": "ACTIVE", "STOP": "STOPPED", "DELETE": "STOPPED"}
REPEATING_DEPOSITS = {"BANK_RD", "PO_RD"}
ACCOUNT_TYPES = (
    ("credit", "CREDIT_CARD"),
    ("salary", "SALARY"),
    ("current", "CURRENT"),
    ("wallet", "WALLET"),
    ("cash", "CASH"),
)
MOST = Decimal(10) ** 13
WEEKDAYS = ("MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY")
WEEKS = ("FIRST", "SECOND", "THIRD", "FOURTH", "LAST")
# "This SIP" is the one whose page is open
THIS = re.compile(r"(this|that|it|the)?\s*(one|sip|payment|plan)?", re.IGNORECASE)
RHYTHMS = {"DAY": "daily", "WEEK": "weekly", "MONTH": "monthly", "YEAR": "yearly|annually"}
MOST_FOUND = 5
MOST_DELETED = 30


class Unclear(Exception):
    """What to ask the user."""


def _number(value: float | None, places: str = "0.01") -> Decimal | None:
    if value is None or not math.isfinite(value) or not 0 < value < MOST:
        return None
    return Decimal(str(value)).quantize(Decimal(places)) or None


def _day(text: str | None) -> date | None:
    try:
        on = date.fromisoformat(text or "")
    except ValueError:
        return None
    return on if EARLIEST <= on <= LATEST else None


def _day_rule(ask: HeardAsk) -> DayRule | None:
    """The day of something new, as it was named."""
    if ask.weekday:
        return DayRule(weekday=WEEKDAYS.index(ask.weekday), week=WEEKS.index(ask.week) if ask.week else None)
    return DayRule(day=ask.day_of_month) if ask.day_of_month and 1 <= ask.day_of_month <= 31 else None


def _is_only_per(words: str, unit: str) -> bool:
    """Whether a rhythm was only named beside the amount, as in "2,500 a month"."""
    name = unit.lower()
    if re.search(rf"\b(?:{RHYTHMS[unit]}|(?:every|each)\s+{name}|once\s+an?\s+{name})\b", words, re.IGNORECASE):
        return False
    return bool(re.search(rf"(?:\ban?\s+|\bper\s+|/\s*){name}\b", words, re.IGNORECASE))


def _list(names: Sequence[str]) -> str:
    return names[0] if len(names) == 1 else f"{', '.join(names[:-1])} or {names[-1]}"


class Builder:
    """Reads only what the asks are about, and each thing once."""

    def __init__(
        self, db: Session, user_id: int, now: Situation, said: str, request_id: int, sip_id: int | None = None
    ):
        self.db = db
        self.user_id = user_id
        self.now = now
        self.said = said  # with the messages before it
        self.request_id = request_id
        self.sip_id = sip_id  # the one whose page is open

    def build(
        self, asks: list[HeardAsk], drafts: dict[int, InvestmentDraft], transactions: list[VoiceDraft]
    ) -> list[Part]:
        parts: list[Part] = []
        repeating = []
        new = [ask for ask in asks if ask.do == "ADD" and ask.thing == "TRANSACTION"]
        for place, ask in enumerate(asks):
            if new and ask in new and self.now.accounts:
                if ask is new[0]:
                    parts.append(self._transactions(transactions or [self._from_ask(item) for item in new]))
            elif place in drafts:
                parts.append(self._draft(drafts[place], ask))
            elif ask.do == "ADD" and ask.thing in ("TRANSACTION", "SIP", "TRADE", "HOLDING"):
                parts.append(self._not_filled(ask))
            elif ask.thing in ("SIP", "PAYMENT") and ask.do not in ("ADD", "OPEN") and not self._is_form(ask):
                repeating.append(ask)
            else:
                try:
                    parts.append(self._other(ask))
                except Unclear as question:
                    parts.append(TextPart(text=str(question)))
        if repeating:
            parts = self._payments(repeating) + parts
        return parts or [TextPart(text=CAN_DO)]

    # ---------- What there is ----------

    @cached_property
    def payments(self) -> list[Payment]:
        return payment_change_service.current(self.db, self.user_id)

    @cached_property
    def assets(self) -> list[Investments]:
        mine = select(Investments).where(Investments.user_id == self.user_id, Investments.closed_on.is_(None))
        return list(self.db.scalars(mine.order_by(Investments.id)))

    @cached_property
    def loans(self) -> list[Loans]:
        return [item.details for item in loan_service.all_of(self.db, self.user_id)]

    @cached_property
    def balances(self):
        return [item for item in balance_service.accounts(self.db, self.user_id) if item.closed_on is None]

    @cached_property
    def goals(self) -> list[Goals]:
        return list(self.db.scalars(select(Goals).where(Goals.user_id == self.user_id).order_by(Goals.id)))

    @cached_property
    def categories(self):
        return [item for item in category_service.list_all(self.db, self.user_id) if not item.is_hidden]

    # ---------- Something new that was filled in by the models ----------

    def _transactions(self, drafts: list[VoiceDraft]) -> Part:
        """All that were told, in one card."""
        ready = [VoiceDraftOut(**dict(draft), request_id=self.request_id) for draft in drafts]
        return MoneyPart(draft=ready[0]) if len(ready) == 1 else SeveralMoneyPart(drafts=ready)

    def _from_ask(self, ask: HeardAsk) -> VoiceDraft:
        """With only what the ask says, when the details weren't understood."""
        name = ask.names[0] if ask.names else None
        fields = {"amount": ask.amount, "payee": name, "account": ask.account, "date": ask.date, "note": ask.note}
        return check(Heard(kind=None, to_account=None, **fields), ask.words or self.said, self.now, self.said)

    def _draft(self, draft: InvestmentDraft, ask: HeardAsk) -> Part:
        rule = _day_rule(ask)
        if draft.sip and rule and rule.week is not None and draft.sip.interval_unit == "MONTH":
            draft.sip.start_date = rule.first_from(draft.sip.start_date or self.now.today)
            draft.sip.repeat_on = rule.repeat_on
        spoken_asset_service.find(self.db, self.user_id, draft)
        return InvestmentPart(draft=InvestmentDraftOut(**dict(draft), request_id=self.request_id))

    def _not_filled(self, ask: HeardAsk) -> Part:
        if ask.thing == "TRANSACTION" and not self.now.accounts:
            return OpenPart(text="Add an account first, then tell me what you spend from it.", **_page("ACCOUNTS"))
        return TextPart(
            text=f"That was a lot at once. Save these first, then tell me again: “{ask.words or ask.thing}”"
        )

    # ---------- SIPs, recurring payments and EMIs ----------

    def _is_form(self, ask: HeardAsk) -> bool:
        """What the card of old and new payments has no place for."""
        if ask.thing == "SIP" and ask.do == "DELETE":
            return True
        if ask.do != "CHANGE":
            return False
        # A SIP has no name, category or note of its own
        has_more = ask.thing != "SIP" and bool(ask.new_name or ask.category or ask.note)
        return has_more or self._wanted(ask)[0].is_empty

    def _wanted(self, ask: HeardAsk) -> tuple[Wanted, list[str]]:
        account_id, note = account_said(ask.account, plain(self.said), self.now.accounts)
        notes = [note] if note and ask.account else []
        wanted = Wanted(account_id=account_id, end_date=_day(ask.end_date), no_end=bool(ask.no_end))
        if ask.do == "SKIP":
            return Wanted(skip=True), []
        if ask.do in STATUS:
            last = _day(ask.end_date) or _day(ask.date)
            if ask.do == "STOP" and last and last > self.now.today:
                return Wanted(end_date=last), []
            return Wanted(status=STATUS[ask.do]), []
        wanted.way = ask.way
        wanted.amount = _number(ask.amount)
        if ask.way in ("MORE", "LESS"):
            wanted.percent = _number(ask.percent)
        if wanted.amount is None and wanted.percent is None:
            wanted.units = _number(ask.units, "0.000001")
            wanted.times = _number(ask.times, "0.0001")
        wanted.next_date = _day(ask.date)
        if ask.day_of_month and 1 <= ask.day_of_month <= 31:
            wanted.day = ask.day_of_month
        wanted.weekday = WEEKDAYS.index(ask.weekday) if ask.weekday else None
        wanted.week = WEEKS.index(ask.week) if ask.week else None
        if ask.interval:
            wanted.interval = ask.interval
            wanted.every = ask.every if ask.every and 1 <= ask.every <= 365 else 1
            wanted.only_per = (
                wanted.has_size and wanted.every == 1 and _is_only_per(ask.words or self.said, ask.interval)
            )
        if self._is_unheard(ask):
            notes.append("Check the amounts. One isn't the same as a number that was in your message.")
        return wanted, notes

    @cached_property
    def _numbers(self) -> set[Decimal]:
        return spoken_numbers(self.said)

    def _is_unheard(self, ask: HeardAsk) -> bool:
        amount = _number(ask.amount)
        return amount is not None and amount not in self._numbers

    def _payments(self, asks: list[HeardAsk]) -> list[Part]:
        """One card for all of them, so that the user checks and confirms once."""
        chosen: dict[tuple[str, int], tuple[Payment, Wanted, bool]] = {}
        notes: list[str] = []
        forms: list[Part] = []
        left_out: list[str] = []
        for ask in asks:
            wanted, said = self._wanted(ask)
            notes += said
            stays, unknown = self._left_out(ask)
            left_out += [item.name for item in stays]
            notes += unknown
            found, missing = self._meant(ask, stays)
            if unknown:
                found = [(payment, False) for payment, _ in found]
            for name in missing:
                if form := self._instead(ask, name):
                    forms.append(form)
                else:
                    notes.append(f"Nothing called {name} repeats in Kosh." if name else "There is no such payment yet.")
            for payment, is_sure in found:
                before = chosen.get((payment.kind, payment.id))
                together = before[1].then(wanted) if before else wanted
                chosen[payment.kind, payment.id] = (payment, together, is_sure or bool(before and before[2]))
        names = {item.id: item.name for item in self.now.accounts}
        changes: list[ChangedPayment] = []
        for payment, wanted, is_sure in chosen.values():
            try:
                change = payment_change_service.work_out(payment, wanted, names)
            except CantBe as reason:
                notes.append(f"{payment.name}: {reason}")
            else:
                change.is_sure = is_sure
                if told := payment_change_service.remark(payment, wanted, change.after):
                    notes.append(f"{payment.name}: {told}")
                changes.append(change)
        notes = list(dict.fromkeys(notes))
        if changes:
            return [PaymentsPart(changes=changes, notes=notes, left_out=list(dict.fromkeys(left_out))), *forms]
        return [*forms, *([TextPart(text=" ".join(notes))] if notes else [])]

    def _left_out(self, ask: HeardAsk) -> tuple[list[Payment], list[str]]:
        """The payments that are to stay as they are, and what to say when it isn't clear which those are."""
        stays, unknown = [], []
        pool = [item for item in self.payments if (item.kind == "SIP") == (ask.thing == "SIP")]
        for name in filter(None, map(str.strip, ask.but_not)):
            if THIS.fullmatch(name):
                found = [item for item in pool if (item.kind, item.id) == ("SIP", self.sip_id)]
                text = "You wanted to leave one out, but it isn't clear which. Tick only those to change."
            else:
                found = fitting(name, pool, _text) or fitting(name, self.payments, _text)
                text = f"Nothing called {name} was found to leave out. Tick only those to change."
            stays += found
            if not found:
                unknown.append(text)
        return stays, unknown

    def _meant(self, ask: HeardAsk, stays: Sequence[Payment] = ()) -> tuple[list[tuple[Payment, bool]], list[str]]:
        """The payments that were named, each with whether that is clear, and the names that fit none."""
        names = [name for name in ask.names if not THIS.fullmatch(name.strip())]
        if self.sip_id and not names and not ask.all_of_them:
            opened = [(item, True) for item in self.payments if (item.kind, item.id) == ("SIP", self.sip_id)]
            if opened:
                return opened, []
        pool = [item for item in self.payments if self._is_in(item, ask)]
        usual = [item for item in pool if (item.kind == "SIP") == (ask.thing == "SIP")]
        usual = [item for item in usual if item not in stays]
        pool = [item for item in pool if item not in stays]
        if not names:
            is_sure = bool(ask.all_of_them) or len(usual) == 1
            return [(item, is_sure) for item in usual], [] if usual else [""]
        found, missing = [], []
        for name in names:
            # People say "SIP" for a deposit and "payment" for a SIP
            fits = fitting(name, usual, _text) or fitting(name, pool, _text)
            if not fits:
                missing.append(name)
            found += [(item, bool(ask.all_of_them) or len(fits) == 1) for item in fits]
        return found, missing

    def _is_in(self, payment: Payment, ask: HeardAsk) -> bool:
        if ask.sip_kind and payment.sip_kind not in (None, ask.sip_kind):
            return False
        if ask.paid_from:
            account_id, _ = account_said(ask.paid_from, plain(self.said), self.now.accounts)
            if account_id is not None and payment.terms.account_id != account_id:
                return False
        before = _number(ask.old_amount)
        return before is None or payment.terms.amount == before

    def _instead(self, ask: HeardAsk, name: str) -> Part | None:
        """Instalments of a recurring deposit, and a loan whose EMI isn't known yet, are changed in their own form."""
        if ask.do != "CHANGE" or not name:
            return None
        deposits = [item for item in self.assets if item.type in REPEATING_DEPOSITS]
        for thing, items in (("ASSET", deposits), ("LOAN", self.loans)):
            if fits := fitting(name, items, _text):
                return FormPart(thing=thing, found=self._as_found(thing, fits), values=self._values(ask))
        return None

    # ---------- Everything else ----------

    def _other(self, ask: HeardAsk) -> Part:
        if ask.do == "OPEN":
            return self._open(ask)
        if ask.thing == "OTHER":
            return TextPart(text=CAN_DO)
        if ask.thing == "TRANSACTION":
            return self._transaction(ask)
        if ask.thing == "RULE" and ask.do == "ADD":
            return self._rule(ask)
        if ask.thing == "CATEGORY" and (ask.do == "ADD" or ask.new_name):
            return self._category(ask)
        if ask.thing in ON_ITS_PAGE:
            text, page = ON_ITS_PAGE[ask.thing]
            return OpenPart(text=text, **_page(page))
        if ask.do == "ADD":
            return FormPart(thing=ask.thing, values=self._values(ask))
        if ask.thing in ("SIP", "PAYMENT"):
            return self._payment_form(ask)
        return self._thing(ask)

    def _open(self, ask: HeardAsk) -> Part:
        if ask.names:
            name = " ".join(ask.names)[:100]
            return OpenPart(
                text=f"This is what I have on {name}.", label=f"Search for {name}", to=f"/search?q={quote(name)}"
            )
        page = ask.page or ON_ITS_PAGE.get(ask.thing, ("", "DASHBOARD"))[1]
        return OpenPart(text="Here you go.", **_page(page))

    def _values(self, ask: HeardAsk) -> Values:
        """What was said, as the fields of a form."""
        account_id, _ = account_said(ask.account, plain(self.said), self.now.accounts)
        name = (ask.new_name or (ask.names[0] if ask.names and ask.do == "ADD" else None) or "").strip()[:60] or None
        values = Values(
            name=name,
            amount=_number(ask.amount) if ask.way not in ("MORE", "LESS") else None,
            date=_day(ask.date),
            end_date=_day(ask.end_date),
            interval_count=(ask.every if ask.every and 1 <= ask.every <= 365 else 1) if ask.interval else None,
            interval_unit=ask.interval,
            account_id=account_id,
            category_id=self._category_id(ask.category),
            note=(ask.note or "").strip()[:200] or None,
        )
        if ask.do == "ADD" and ask.thing == "PAYMENT" and (rule := _day_rule(ask)):
            values.date = rule.first_from(values.date or self.now.today)
            values.repeat_on = rule.repeat_on
        about = plain(f"{name or ''} {ask.note or ''} {ask.words or ''}")
        if ask.thing == "ACCOUNT":
            values.bank = find_bank(about)
            values.account_type = next((key for word, key in ACCOUNT_TYPES if word in about), "SAVINGS")
        if ask.thing == "ASSET":
            kinds = [item for item in TYPES.values() if not item.retired]
            fits = fitting(ask.note or name or "", kinds, lambda item: item.name)
            values.asset_type = fits[0].key if fits else None
        return values

    def _category_id(self, said: str | None) -> int | None:
        fits = fitting(said, self.categories, lambda item: item.name) if said else []
        # A subcategory says more than the main category of the same name
        return min(fits, key=lambda item: (item.parent_id is None, len(item.name))).id if fits else None

    def _payment_form(self, ask: HeardAsk) -> Part:
        found, _ = self._meant(ask)
        if not found:
            raise Unclear(f"Nothing called {' or '.join(ask.names) or 'that'} repeats in Kosh.")
        payments = [payment for payment, _ in found]
        things = [
            FoundThing(
                thing={"SIP": "SIP", "PAYMENT": "PAYMENT", "EMI": "LOAN"}[item.kind],
                ref=RowId.of(payment_change_service.TABLES[item.kind], item.id),
                name=item.name,
                detail=f"{rupees(item.terms.amount)} · {item.terms.frequency}"
                if item.terms.amount
                else item.terms.frequency,
            )
            for item in payments
        ]
        if ask.do == "DELETE":
            return self._delete(ask, things, len(things))
        values = self._values(ask)
        wanted, _ = self._wanted(ask)
        if len(payments) == 1 and payments[0].kind == "PAYMENT" and not wanted.is_empty:
            self._work_out(payments[0], wanted, values)
        return FormPart(thing=things[0].thing, found=things[:MOST_DELETED], values=values)

    def _work_out(self, payment: Payment, wanted: Wanted, values: Values) -> None:
        """Into the form goes only what becomes different, the same as on the card."""
        try:
            change = payment_change_service.work_out(payment, wanted, {}).change
        except CantBe as reason:
            raise Unclear(f"{payment.name}: {reason}") from None
        values.amount, values.end_date = change.amount, change.end_date
        plan = change.schedule
        values.date = plan and plan.next_date
        values.interval_count, values.interval_unit = plan and plan.interval_count, plan and plan.interval_unit
        values.repeat_on = plan and plan.repeat_on

    def _delete(self, ask: HeardAsk, things: list[FoundThing], total: int) -> Part:
        return DeletePart(found=things[:MOST_DELETED], total=total, is_sure=total == 1 or bool(ask.all_of_them))

    def _as_found(self, thing: Thing, items: Sequence) -> list[FoundThing]:
        tables = {"ASSET": "investments", "LOAN": "loans", "ACCOUNT": "accounts", "GOAL": "goals"}
        details: dict[str, Callable] = {
            "ASSET": lambda item: TYPES[item.type].name,
            "LOAN": lambda item: item.lender,
            "ACCOUNT": lambda item: item.bank,
            "GOAL": lambda item: f"{rupees(item.target_amount)} by {item.target_date:%B %Y}",
        }
        return [
            FoundThing(thing=thing, ref=RowId.of(tables[thing], item.id), name=item.name, detail=details[thing](item))
            for item in items
        ]

    def _thing(self, ask: HeardAsk) -> Part:
        """An account, a loan, a goal or another investment that is there already."""
        items = {"ASSET": "assets", "LOAN": "loans", "ACCOUNT": "balances", "GOAL": "goals"}[ask.thing]
        mine, what = getattr(self, items), WORDS[ask.thing]
        if not mine:
            raise Unclear(f"You have no {what} in Kosh yet.")
        name = ask.names[0] if ask.names else ""
        fits = self._accounts(name, mine) if name and ask.thing == "ACCOUNT" else []
        fits = fits or (fitting(name, mine, _text) if name else mine)
        if not fits:
            raise Unclear(f"You have no {what} called {name}. You have {_list([item.name for item in mine[:5]])}.")
        if ask.do == "DELETE":
            return self._delete(ask, self._as_found(ask.thing, fits), len(fits))
        if ask.do == "STOP" and ask.thing in ("ACCOUNT", "GOAL"):
            one = self._one(fits, what)
            is_account = ask.thing == "ACCOUNT"
            return StepPart(
                step="CLOSE_ACCOUNT" if is_account else "FINISH_GOAL",
                title=f"{'Close' if is_account else 'Mark as done:'} {one.name}",
                ref=RowId.of("accounts" if is_account else "goals", one.id),
                values=Values(),
            )
        if ask.do in ("PAUSE", "RESUME", "SKIP", "STOP"):
            raise Unclear(f"{fits[0].name} can't be paused, skipped or stopped. You can change or delete it.")
        if ask.thing in ("ACCOUNT", "LOAN") and ask.amount and not (ask.new_name or ask.note or ask.account):
            return self._set_money(ask, self._one(fits, what))
        return FormPart(thing=ask.thing, found=self._as_found(ask.thing, fits[:MOST_DELETED]), values=self._values(ask))

    def _accounts(self, name: str, mine: Sequence) -> list:
        """ "Kotak credit card" is the card, and not the savings account at the same bank."""
        known = [SpokenAccount(item.id, item.name, item.type, item.bank, item.last4) for item in mine]
        ids = {item.id for item in named_accounts(set(plain(name).split()) - FILLER, known)}
        return [item for item in mine if item.id in ids]

    def _one(self, fits: Sequence, what: str):
        if len(fits) > 1:
            raise Unclear(f"More than one {what} fits: {_list([item.name for item in fits[:5]])}. Say which one.")
        return fits[0]

    def _set_money(self, ask: HeardAsk, item) -> Part:
        """What the bank or the lender shows now."""
        amount = _number(ask.amount)
        if amount is None or ask.way in ("MORE", "LESS"):
            raise Unclear(f"Say what {item.name} shows now, such as “{item.name} is 41,200”.")
        if ask.thing == "LOAN":
            loans = loan_service.list_all(self.db, self.user_id)
            before = next(loan.owed for loan in loans if loan.id == item.id)
        else:
            before = -item.balance if item.type == "CREDIT_CARD" else item.balance
        is_owed = ask.thing == "LOAN" or item.type == "CREDIT_CARD"
        return StepPart(
            step="SET_OWED" if ask.thing == "LOAN" else "SET_BALANCE",
            title=f"{'Owed on' if is_owed else 'Balance of'} {item.name}",
            before=None if before is None else rupees(before),
            after=rupees(amount),
            ref=RowId.of("loans" if ask.thing == "LOAN" else "accounts", item.id),
            values=Values(amount=amount),
        )

    def _rule(self, ask: HeardAsk) -> Part:
        payee = (ask.names[0] if ask.names else "").strip()[:60]
        if not payee:
            raise Unclear("Say who the rule is for, such as “Always put Anthropic under subscriptions”.")
        category_id = self._category_id(ask.category)
        if category_id is None:
            what = f"There is no category called {ask.category}" if ask.category else "Say the category too"
            raise Unclear(f"{what}. Say it like “Always put {payee} under groceries”.")
        return StepPart(
            step="ADD_RULE",
            title=f"Category for {payee}",
            after=self._category_name(category_id),
            values=Values(name=payee, category_id=category_id),
        )

    def _category_name(self, category_id: int) -> str:
        names = {item.id: item for item in self.categories}
        found = names[category_id]
        main = names.get(found.parent_id)
        return f"{main.name} › {found.name}" if main else found.name

    def _category(self, ask: HeardAsk) -> Part:
        name = (ask.names[0] if ask.names else ask.category or "").strip()[:60]
        if not name:
            raise Unclear("Say the name of the category.")
        if ask.do == "ADD":
            main = self._category_id(ask.category) if ask.names and ask.category else None
            inside = next((item for item in self.categories if item.id == main and item.parent_id is None), None)
            return StepPart(
                step="ADD_CATEGORY",
                title="New subcategory" if inside else "New category",
                after=f"{inside.name} › {name}" if inside else name,
                values=Values(name=name, category_id=inside.id if inside else None),
            )
        fits = fitting(name, self.categories, lambda item: item.name)
        if not fits:
            raise Unclear(f"There is no category called {name}.")
        one = self._one(fits, "category")
        return StepPart(
            step="RENAME_CATEGORY",
            title="New name for a category",
            before=one.name,
            after=ask.new_name.strip()[:60],
            ref=one.id,
            values=Values(name=ask.new_name.strip()[:60]),
        )

    # ---------- Transactions ----------

    def _transaction(self, ask: HeardAsk) -> Part:
        found, total = self._find_entries(ask)
        if not found:
            raise Unclear("I found no such transaction. Say who it was with, the amount or the day.")
        things = [self._entry(item) for item in found]
        if ask.do == "DELETE":
            return self._delete(ask, things, total)
        values = self._values(ask)
        amount = _number(ask.amount)
        if ask.way in ("MORE", "LESS") and amount and len(found) == 1:
            values.amount = max(found[0].amount + (amount if ask.way == "MORE" else -amount), Decimal(0)) or None
        return FormPart(thing="TRANSACTION", found=things[:MOST_FOUND], values=values)

    def _find_entries(self, ask: HeardAsk) -> tuple[list[EntryOut], int]:
        is_gone = ask.do == "DELETE"
        on = _day(ask.old_date) or (_day(ask.date) if is_gone else None)
        amount = _number(ask.old_amount) or (_number(ask.amount) if is_gone else None)
        about = {"since": on, "until": on, "lowest": amount, "highest": amount}
        limit = MOST_DELETED if is_gone else MOST_FOUND
        found: dict[int, EntryOut] = {}
        total = 0
        for name in ask.names[:MOST_FOUND] or [None]:
            page = entry_service.list_page(
                self.db, self.user_id, Narrowing(q=name and name[:100], **about), limit=limit
            )
            total += page.total
            found |= {item.id: item for item in page.items}
        if not found and ask.names and (on or amount):  # the name can be spelled in another way
            page = entry_service.list_page(self.db, self.user_id, Narrowing(**about), limit=limit)
            total, found = page.total, {item.id: item for item in page.items}
        return list(found.values())[:limit], total

    def _entry(self, item: EntryOut) -> FoundThing:
        name = (
            item.payee or item.note or {"TRANSFER": f"To {item.to_account_name}"}.get(item.kind, item.kind.capitalize())
        )
        detail = f"{rupees(item.amount)} · {item.entry_date.day} {item.entry_date:%b %Y} · {item.account_name}"
        ref = RowId.of("account_entries", item.id)
        return FoundThing(thing="TRANSACTION", ref=ref, name=name, detail=detail, entry=item)


def _page(name: str) -> dict[str, str]:
    label, to = PAGES[name]
    return {"label": f"Open {label}", "to": to}


def _text(item) -> str:
    """All the words that one of the user's things is known by."""
    more = (getattr(item, name, None) for name in ("also", "lender", "institution", "bank"))
    kind = TYPES[item.type].name if isinstance(item, Investments) else ""
    return " ".join(filter(None, (item.name, *more, kind)))

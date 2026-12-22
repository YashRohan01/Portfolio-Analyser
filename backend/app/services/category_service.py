"""Categories, and which one a payment belongs to: the user's own answers first, then the built-in list."""

from collections.abc import Sequence
from dataclasses import dataclass

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.calculations.payees import longest_match, plain
from app.core.errors import Conflict, InvalidRequest, NotFound
from app.models import AccountEntries, Categories, PayeeRules
from app.schemas.categories import (
    CategoryChange,
    CategoryIn,
    CategoryOut,
    RuleIn,
    RuleOut,
    RulePage,
    RuleSaved,
    SuggestionOut,
)
from app.services.merchant_list import BUILT_IN, MERCHANTS, WORDS

PAYEE = "PAYEE"
KEYWORD = "KEYWORD"


# ---------- Categories ----------


def _ensure(db: Session, user_id: int) -> None:
    """Give the user a copy of every built-in category they don't have yet. The caller commits."""
    known = set(db.scalars(select(Categories.key).where(Categories.user_id == user_id)))
    missing = [item for item in BUILT_IN if item.key not in known]
    if missing:
        rows = [{"user_id": user_id, "key": item.key, "kind": item.kind, "name": item.name} for item in missing]
        db.execute(insert(Categories).values(rows).on_conflict_do_nothing())


def _all(db: Session, user_id: int) -> Sequence[Categories]:
    _ensure(db, user_id)
    return db.scalars(select(Categories).where(Categories.user_id == user_id).order_by(Categories.id)).all()


def _category_out(category: Categories) -> CategoryOut:
    return CategoryOut(**{name: getattr(category, name) for name in CategoryOut.model_fields})


def list_all(db: Session, user_id: int) -> list[CategoryOut]:
    result = [_category_out(item) for item in _all(db, user_id)]
    db.commit()
    return result


def find(db: Session, user_id: int, category_id: int, kind: str | None = None) -> Categories:
    category = db.get(Categories, category_id)
    if category is None or category.user_id != user_id:
        raise NotFound("Category not found")
    if kind is not None and category.kind != kind:
        raise InvalidRequest(f"{category.name} is not a category for {'income' if kind == 'INCOME' else 'expenses'}")
    return category


def _refuse_same_name(db: Session, user_id: int, kind: str, name: str, category_id: int | None = None) -> None:
    same = select(Categories.id).where(
        Categories.user_id == user_id, Categories.kind == kind, func.lower(Categories.name) == name.lower()
    )
    if db.scalar(same.where(Categories.id != (category_id or 0))) is not None:
        raise Conflict(f"You already have a category called {name}")


def add(db: Session, user_id: int, details: CategoryIn) -> CategoryOut:
    _ensure(db, user_id)
    _refuse_same_name(db, user_id, details.kind, details.name)
    category = Categories(user_id=user_id, kind=details.kind, name=details.name)
    db.add(category)
    db.commit()
    return _category_out(category)


def change(db: Session, user_id: int, category_id: int, details: CategoryChange) -> CategoryOut:
    category = find(db, user_id, category_id)
    if details.name is not None:
        _refuse_same_name(db, user_id, category.kind, details.name, category_id)
        category.name = details.name
    if details.is_hidden is not None:
        category.is_hidden = details.is_hidden
    db.commit()
    return _category_out(category)


# ---------- Which category a payment belongs to ----------


@dataclass
class Suggester:
    """One user's rules and categories, read once so that many payments can be looked up."""

    rules: Sequence[PayeeRules]
    built_in: dict[str, Categories]

    def suggest(self, kind: str, payee: str | None, note: str | None = None) -> SuggestionOut:
        key = plain(payee)
        rules = [rule for rule in self.rules if rule.kind == kind]
        for rule in rules:
            if rule.match == PAYEE and rule.pattern == key:
                return SuggestionOut(category_id=rule.category_id, reason="REMEMBERED" if rule.category_id else "ASK")

        words = {rule.pattern: rule for rule in rules if rule.match == KEYWORD}
        for text in (key, plain(note)):
            if found := longest_match(text, words):
                return SuggestionOut(category_id=words[found].category_id, reason="KEYWORD")

        if kind == "EXPENSE" and (found := longest_match(key, MERCHANTS)):
            return self._built_in(MERCHANTS[found], "MERCHANT")
        for text in (key, plain(note)):
            if found := longest_match(text, WORDS[kind]):
                return self._built_in(WORDS[kind][found], "WORDS")
        return SuggestionOut(category_id=None, reason="UNKNOWN")

    def _built_in(self, key: str, reason: str) -> SuggestionOut:
        category = self.built_in[key]
        if category.is_hidden:  # the user doesn't want it, so ask
            return SuggestionOut(category_id=None, reason="UNKNOWN")
        return SuggestionOut(category_id=category.id, reason=reason)


def suggester(db: Session, user_id: int) -> Suggester:
    categories = {item.key: item for item in _all(db, user_id) if item.key}
    rules = db.scalars(select(PayeeRules).where(PayeeRules.user_id == user_id)).all()
    return Suggester(rules, categories)


def suggest(db: Session, user_id: int, kind: str, payee: str | None, note: str | None = None) -> SuggestionOut:
    result = suggester(db, user_id).suggest(kind, payee, note)
    db.commit()  # the first look-up creates the user's categories
    return result


# ---------- Rules ----------


def _find_rule(db: Session, user_id: int, rule_id: int) -> PayeeRules:
    rule = db.get(PayeeRules, rule_id)
    if rule is None or rule.user_id != user_id:
        raise NotFound("Rule not found")
    return rule


def _covered(db: Session, rules: Sequence[PayeeRules], user_id: int) -> dict[int, list[AccountEntries]]:
    """The past transactions each rule decides. An answer about a payee wins over a word."""
    result: dict[int, list[AccountEntries]] = {rule.id: [] for rule in rules}
    by_payee = {(rule.kind, rule.pattern): rule for rule in rules if rule.match == PAYEE}
    by_word: dict[str, dict[str, PayeeRules]] = {"EXPENSE": {}, "INCOME": {}}
    for rule in rules:
        if rule.match == KEYWORD:
            by_word[rule.kind][rule.pattern] = rule
    entries = db.scalars(
        select(AccountEntries).where(AccountEntries.user_id == user_id, AccountEntries.kind.in_(["EXPENSE", "INCOME"]))
    )
    for entry in entries:
        key = entry.payee_key or ""
        rule = by_payee.get((entry.kind, key))
        if rule is None:
            words = by_word[entry.kind]
            found = longest_match(key, words) or longest_match(plain(entry.note), words)
            rule = words[found] if found else None
        if rule is not None:
            result[rule.id].append(entry)
    return result


def _rules(db: Session, user_id: int) -> Sequence[PayeeRules]:
    return db.scalars(select(PayeeRules).where(PayeeRules.user_id == user_id).order_by(PayeeRules.label)).all()


def list_rules(db: Session, user_id: int, q: str = "", limit: int = 30, offset: int = 0) -> RulePage:
    rules = _rules(db, user_id)
    covered = _covered(db, rules, user_id)
    names = {item.id: item.name for item in _all(db, user_id)}
    db.commit()
    found = [rule for rule in rules if q.strip().lower() in f"{rule.label} {names.get(rule.category_id, '')}".lower()]
    items = [_rule_out(rule, names.get(rule.category_id), len(covered[rule.id])) for rule in found[offset:][:limit]]
    return RulePage(total=len(found), items=items)


def _rule_out(rule: PayeeRules, category_name: str | None, used: int) -> RuleOut:
    return RuleOut(
        id=rule.id,
        kind=rule.kind,
        match=rule.match,
        text=rule.label,
        category_id=rule.category_id,
        category_name=category_name,
        used=used,
    )


def save_rule(db: Session, user_id: int, details: RuleIn, rule_id: int | None = None) -> RuleSaved:
    category = find(db, user_id, details.category_id, details.kind) if details.category_id else None
    pattern = plain(details.text)
    if not pattern:
        raise InvalidRequest("Enter a name with letters or numbers")
    rule = _find_rule(db, user_id, rule_id) if rule_id else PayeeRules(user_id=user_id)
    same = select(PayeeRules.id).where(
        PayeeRules.user_id == user_id,
        PayeeRules.kind == details.kind,
        PayeeRules.match == details.match,
        PayeeRules.pattern == pattern,
        PayeeRules.id != (rule_id or 0),
    )
    if db.scalar(same) is not None:
        raise Conflict(f"You already have a rule for {details.text}")
    rule.kind, rule.match, rule.pattern, rule.label = details.kind, details.match, pattern, details.text
    rule.category_id = details.category_id
    db.add(rule)
    db.flush()
    entries = _covered(db, _rules(db, user_id), user_id)[rule.id]
    changed = 0
    if category is not None and details.apply_to != "NONE":
        for entry in entries:
            if entry.category_id is None or (details.apply_to == "ALL" and entry.category_id != category.id):
                entry.category_id = category.id
                changed += 1
    db.commit()
    return RuleSaved(**_rule_out(rule, category and category.name, len(entries)).model_dump(), changed=changed)


def delete_rule(db: Session, user_id: int, rule_id: int) -> None:
    db.delete(_find_rule(db, user_id, rule_id))
    db.commit()


def remember(db: Session, user_id: int, entry: AccountEntries, answer: str) -> None:
    """Keep the user's answer about a payee. ALWAYS also sorts earlier payments to it. The caller commits."""
    category_id = entry.category_id if answer == "ALWAYS" else None
    values = {"label": entry.payee, "category_id": category_id}
    db.execute(
        insert(PayeeRules)
        .values(user_id=user_id, kind=entry.kind, match=PAYEE, pattern=entry.payee_key, **values)
        .on_conflict_do_update(constraint="uq_payee_rules_pattern", set_=values)
    )
    if answer == "ALWAYS":
        earlier = db.scalars(
            select(AccountEntries).where(
                AccountEntries.user_id == user_id,
                AccountEntries.kind == entry.kind,
                AccountEntries.payee_key == entry.payee_key,
                AccountEntries.category_id.is_(None),
            )
        )
        for item in earlier:
            item.category_id = category_id

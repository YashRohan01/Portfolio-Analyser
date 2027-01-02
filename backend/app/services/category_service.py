"""Categories, and which one a payment belongs to: the user's own answers first, then the built-in list.

Expenses and income share one set of categories, so a payment of either kind can be in any of them."""

from collections.abc import Iterable, Sequence
from dataclasses import dataclass

from sqlalchemy import func, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.calculations.payees import contains, longest_match, plain
from app.core.errors import Conflict, InvalidRequest, NotFound
from app.models import (
    AccountEntries,
    Categories,
    PayeeRules,
    RecurringPayments,
    StatementImports,
    StatementLines,
    Users,
)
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
from app.services import activity_recorder
from app.services.merchant_list import ALL, MAIN_WORDS, PLACES, REPLACED, built_in_keys

PAYEE = "PAYEE"
KEYWORD = "KEYWORD"
PARENTS = {item.key: parent for item, _, parent in ALL}
GONE = "~"  # stands before the key of a category that was replaced and has no payments any more
USES = (AccountEntries, PayeeRules, StatementLines, RecurringPayments)  # what can be in a category


# ---------- Categories ----------


def _rows(db: Session, user_id: int) -> Sequence[Categories]:
    """Everything the user has, also the built-in ones that the list doesn't have any more."""
    query = select(Categories).where(Categories.user_id == user_id).execution_options(populate_existing=True)
    return db.scalars(query).all()


def _ids(categories: Sequence[Categories]) -> dict[str | None, int | None]:
    """The id of each built-in category by its key."""
    return {None: None, **{item.key: item.id for item in categories if item.key}}


def _is_gone(category: Categories) -> bool:
    return (category.key or "").startswith(GONE)


def _doubles(categories: Sequence[Categories]) -> list[tuple[Categories, Categories]]:
    """The user's own categories that have the name of another one in the same place, each with the one that stays.
    Expenses and income had their own categories once, so the same name could be in both."""
    first: dict[tuple[int | None, str], Categories] = {}
    doubles = []
    for item in sorted(categories, key=lambda item: (item.key is None, item.id)):  # the built-in ones stay
        if _is_gone(item):
            continue
        kept = first.setdefault((item.parent_id, item.name.lower()), item)
        if kept is not item and not item.key:
            doubles.append((item, kept))
    return doubles


def _follows_list(categories: Sequence[Categories]) -> bool:
    ids = _ids(categories)
    return (
        PLACES.keys() <= ids.keys()
        and not REPLACED.keys() & ids.keys()
        and all(item.parent_id == ids[PARENTS[item.key]] for item in categories if item.key in PARENTS)
        and not _doubles(categories)
    )


def _ensure(db: Session, user_id: int) -> Sequence[Categories]:
    """Bring the user's categories in step with the built-in list, and answer with them. The caller commits."""
    db.flush()
    if _follows_list(categories := _rows(db, user_id)):
        return categories
    # A page asks for several things at once, and only one of them may do this
    db.execute(select(Users.id).where(Users.id == user_id).with_for_update(key_share=True))
    categories = _rows(db, user_id)
    if _follows_list(categories):
        return categories
    known = _ids(categories)
    with activity_recorder.paused(db):  # undoing what the user did now must not take the list away
        _rename(categories)
        for parts in (False, True):  # the main ones first, because the others point at them
            _add_missing(db, user_id, parts)
        _rearrange(db, user_id)
        _merge_doubles(db, user_id)
        _move_into_parts(db, user_id, {key: parent for key, parent in PARENTS.items() if parent and key not in known})
    return _rows(db, user_id)


def _rename(categories: Sequence[Categories]) -> None:
    was = {item.key: item for item, _, _ in ALL}
    for category in categories:
        if category.key in was and category.name in was[category.key].was:
            category.name = was[category.key].name


def _add_missing(db: Session, user_id: int, parts: bool) -> None:
    db.flush()
    categories = _rows(db, user_id)
    ids = _ids(categories)
    own = {(item.parent_id, item.name.lower()): item for item in categories if not item.key}
    for item, kind, parent in ALL:
        if item.key in ids or bool(parent) != parts:
            continue
        if same := own.get((ids[parent], item.name.lower())):
            same.key = item.key  # the user had made this one already
        else:
            db.add(Categories(user_id=user_id, key=item.key, kind=kind, name=item.name, parent_id=ids[parent]))
    db.flush()


def _rearrange(db: Session, user_id: int) -> None:
    """Put every category where the list has it. Payments and rules of a replaced one go to the one that replaced it."""
    categories = _rows(db, user_id)
    ids = _ids(categories)
    for item in categories:
        if item.key in PARENTS:
            item.parent_id = ids[PARENTS[item.key]]
        elif item.key in REPLACED:
            _move_uses(db, item.id, ids[REPLACED[item.key]])
            item.key = f"{GONE}{item.key}:{item.id}"  # an older version of the app may add it once more
    parents = {item.id: item.parent_id for item in categories}
    for item in categories:  # the user's own ones below a category that is a subcategory now
        while not item.key and item.parent_id and parents[item.parent_id]:
            item.parent_id = parents[item.parent_id]
    db.flush()


def _move_uses(db: Session, category_id: int, to: int) -> None:
    for table in USES:
        db.execute(update(table).where(table.category_id == category_id).values(category_id=to))


def _merge_doubles(db: Session, user_id: int) -> None:
    """Everything in a double goes to the one that stays. The row of the double is kept, but nobody sees it."""
    # The main ones first. What was in them can then be a double in its new place.
    while doubles := _doubles(_rows(db, user_id)):
        kept_ids = {item.id: kept.id for item, kept in doubles}
        for item, kept in doubles:
            _move_uses(db, item.id, kept.id)
            kept.is_hidden = kept.is_hidden and item.is_hidden
            item.key = f"{GONE}DOUBLE:{item.id}"
        for item in _rows_below(db, kept_ids):
            item.parent_id = kept_ids[item.parent_id]
        db.flush()


def _rows_below(db: Session, category_ids: Iterable[int]) -> Sequence[Categories]:
    return db.scalars(select(Categories).where(Categories.parent_id.in_(list(category_ids)))).all()


def _move_into_parts(db: Session, user_id: int, added: dict[str, str]) -> None:
    """Payments and rules that were only in a main category go to a new subcategory of it, where one clearly fits.
    The main category always stays the same, and whatever fits none stays where it is."""
    ids = _ids(_rows(db, user_id))
    mains = {ids[parent]: parent for parent in added.values()}

    def part(kind: str, category_id: int, payee: str | None, note: str) -> int | None:
        keys, _ = built_in_keys(kind, payee or "", note)
        fits = [key for key in keys if added.get(key) == mains[category_id]]
        return ids[fits[0]] if len(fits) == 1 else None

    entries = select(AccountEntries).where(AccountEntries.user_id == user_id, AccountEntries.category_id.in_(mains))
    for entry in db.scalars(entries):
        entry.category_id = part(entry.kind, entry.category_id, entry.payee_key, plain(entry.note)) or entry.category_id
    rules = select(PayeeRules).where(PayeeRules.user_id == user_id, PayeeRules.category_id.in_(mains))
    for rule in db.scalars(rules):
        rule.category_id = part(rule.kind, rule.category_id, rule.pattern, "") or rule.category_id
    db.flush()


def _all(db: Session, user_id: int) -> Sequence[Categories]:
    """The built-in ones in the order of the list, then the user's own."""
    categories = [item for item in _ensure(db, user_id) if not _is_gone(item)]
    return sorted(categories, key=lambda item: (PLACES.get(item.key, len(PLACES)), item.id))


def names(db: Session, user_id: int) -> dict[int | None, tuple[str | None, str | None]]:
    """The names of the main category and the subcategory by category id."""
    categories = {item.id: item for item in _all(db, user_id)}
    result: dict = {None: (None, None)}
    for item in categories.values():
        main = categories.get(item.parent_id)
        result[item.id] = (main.name, item.name) if main else (item.name, None)
    return result


def _category_out(category: Categories) -> CategoryOut:
    return CategoryOut(**{name: getattr(category, name) for name in CategoryOut.model_fields})


def prepare(db: Session, user_id: int) -> None:
    """Makes sure that older payments are in their subcategories before they are added up."""
    _ensure(db, user_id)
    db.commit()


def list_all(db: Session, user_id: int) -> list[CategoryOut]:
    result = [_category_out(item) for item in _all(db, user_id)]
    db.commit()
    return result


def find(db: Session, user_id: int, category_id: int) -> Categories:
    category = db.get(Categories, category_id)
    if category is None or category.user_id != user_id or _is_gone(category):
        raise NotFound("Category not found")
    return category


def _refuse_same_name(
    db: Session, user_id: int, name: str, parent_id: int | None, category_id: int | None = None
) -> None:
    same = select(Categories.id).where(
        Categories.user_id == user_id,
        Categories.parent_id.is_not_distinct_from(parent_id),
        func.lower(Categories.name) == name.lower(),
        func.coalesce(Categories.key, "").not_like(f"{GONE}%"),
    )
    if db.scalar(same.where(Categories.id != (category_id or 0))) is not None:
        raise Conflict(f"You already have a {'subcategory' if parent_id else 'category'} called {name}")


def add(db: Session, user_id: int, details: CategoryIn) -> CategoryOut:
    _ensure(db, user_id)
    if details.parent_id is not None and find(db, user_id, details.parent_id).parent_id is not None:
        raise InvalidRequest("A subcategory can't have subcategories. Choose a main category.")
    _refuse_same_name(db, user_id, details.name, details.parent_id)
    category = Categories(user_id=user_id, name=details.name, parent_id=details.parent_id)
    db.add(category)
    db.commit()
    return _category_out(category)


def change(db: Session, user_id: int, category_id: int, details: CategoryChange) -> CategoryOut:
    category = find(db, user_id, category_id)
    if details.name is not None:
        _refuse_same_name(db, user_id, details.name, category.parent_id, category_id)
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
    categories: Sequence[Categories]

    def __post_init__(self) -> None:
        self._by_key = {item.key: item for item in self.categories if item.key}
        self._by_id = {item.id: item for item in self.categories}

    def suggest(self, kind: str, payee: str | None, note: str | None = None) -> SuggestionOut:
        key, about = plain(payee), plain(note)
        rules = [rule for rule in self.rules if rule.kind == kind]
        for rule in rules:
            if rule.match == PAYEE and rule.pattern == key:
                if rule.category_id:
                    return SuggestionOut(category_id=rule.category_id, reason="REMEMBERED")
                options = [item.id for item in self._fitting(built_in_keys(kind, key, about)[0])]
                return SuggestionOut(category_id=None, reason="ASK", options=options)

        words = {rule.pattern: rule for rule in rules if rule.match == KEYWORD}
        for text in (key, about):
            if found := longest_match(text, words):
                return SuggestionOut(category_id=words[found].category_id, reason="KEYWORD")

        keys, reason = built_in_keys(kind, key, about)
        fitting = self._fitting(keys)
        if not fitting:  # nothing is known, or the user doesn't want it
            return SuggestionOut(category_id=None, reason="UNKNOWN")
        named = [item for item in fitting if self._is_named(item, f"{key} {about}")]
        best = named[0] if named else fitting[0]
        options = [item.id for item in fitting] if len(fitting) > 1 else []
        return SuggestionOut(category_id=best.id, reason=reason, options=options)

    def built_in(self, key: str) -> int | None:
        """The id of a built-in category, unless the user hides it."""
        category = self._by_key.get(key)
        return category.id if category and self._is_shown(category) else None

    def _main(self, category: Categories) -> Categories:
        return self._by_id[category.parent_id] if category.parent_id else category

    def _is_shown(self, category: Categories) -> bool:
        return not category.is_hidden and not self._main(category).is_hidden

    def _fitting(self, keys: list[str]) -> list[Categories]:
        """The categories the user can choose from: the built-in ones, and their own ones with the same name."""
        if not keys:
            return []
        found = [self._by_key[key] for key in keys]
        names = {plain(item.name) for item in found}
        shown = [item for item in found if self._is_shown(item)]
        if not shown:  # without its subcategory, the main category still fits
            shown = [item for item in map(self._main, found) if not item.is_hidden][:1]
        own = [item for item in self.categories if not item.key and plain(item.name) in names and self._is_shown(item)]
        return shown + own

    def _is_named(self, category: Categories, text: str) -> bool:
        """Whether the payment says which category it is for, such as a cab "to the party"."""
        main = self._main(category)
        return any(contains(text, word) for word in (plain(main.name), *MAIN_WORDS.get(main.key, ())))


def suggester(db: Session, user_id: int) -> Suggester:
    categories = _all(db, user_id)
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
    known = names(db, user_id)
    rules = _rules(db, user_id)
    covered = _covered(db, rules, user_id)
    db.commit()
    words = {rule.id: " ".join(filter(None, (rule.label, *known[rule.category_id]))).lower() for rule in rules}
    found = [rule for rule in rules if q.strip().lower() in words[rule.id]]
    items = [_rule_out(rule, known[rule.category_id], len(covered[rule.id])) for rule in found[offset:][:limit]]
    return RulePage(total=len(found), items=items)


def _rule_out(rule: PayeeRules, category: tuple[str | None, str | None], used: int) -> RuleOut:
    return RuleOut(
        id=rule.id,
        kind=rule.kind,
        match=rule.match,
        text=rule.label,
        category_id=rule.category_id,
        category_name=category[0],
        subcategory_name=category[1],
        used=used,
    )


def save_rule(db: Session, user_id: int, details: RuleIn, rule_id: int | None = None) -> RuleSaved:
    category = find(db, user_id, details.category_id) if details.category_id else None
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
    _sort_waiting(db, user_id)
    result = _rule_out(rule, names(db, user_id)[rule.category_id], len(entries))
    db.commit()
    return RuleSaved(**result.model_dump(), changed=changed)


def delete_rule(db: Session, user_id: int, rule_id: int) -> None:
    db.delete(_find_rule(db, user_id, rule_id))
    db.commit()


def remember(db: Session, user_id: int, entry: AccountEntries, answer: str) -> None:
    """Keep the user's answer about a payee. The caller commits.

    ALWAYS also sorts earlier payments to it that the user didn't sort, and those in statements that wait."""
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
                or_(AccountEntries.category_id.is_(None), _is_guess()),
            )
        )
        for item in earlier:
            item.category_id = category_id
        db.execute(
            update(StatementLines)
            .where(
                _is_waiting(user_id),
                StatementLines.kind == entry.kind,
                StatementLines.payee_key == entry.payee_key,
            )
            .values(category_id=category_id, reason="REMEMBERED")
            .execution_options(synchronize_session=False)
        )


def _is_guess():
    """Whether a transaction still has the category that the built-in list gave it in a statement."""
    return (
        select(StatementLines.id)
        .where(
            StatementLines.entry_id == AccountEntries.id,
            StatementLines.category_id == AccountEntries.category_id,
            StatementLines.reason.in_(["MERCHANT", "WORDS"]),
        )
        .exists()
    )


def _is_waiting(user_id: int):
    """Lines of statements in review that the user didn't sort by hand."""
    reviews = select(StatementImports.id).where(
        StatementImports.user_id == user_id, StatementImports.status == "REVIEW"
    )
    return StatementLines.import_id.in_(reviews) & (func.coalesce(StatementLines.reason, "") != "CHOSEN")


def _sort_waiting(db: Session, user_id: int) -> None:
    """A rule also counts for statements that were read before it was made."""
    db.flush()
    known = suggester(db, user_id)
    found: dict[tuple[int | None, str], list[int]] = {}
    lines = db.scalars(
        select(StatementLines).where(_is_waiting(user_id), StatementLines.kind.in_(["EXPENSE", "INCOME"]))
    )
    for line in lines:
        by_rule = known.suggest(line.kind, line.payee, line.description)
        if by_rule.reason in ("REMEMBERED", "KEYWORD", "ASK") and by_rule.category_id != line.category_id:
            found.setdefault((by_rule.category_id, by_rule.reason), []).append(line.id)
    for (category_id, reason), line_ids in found.items():
        db.execute(
            update(StatementLines)
            .where(StatementLines.id.in_(line_ids))
            .values(category_id=category_id, reason=reason)
            .execution_options(synchronize_session=False)
        )

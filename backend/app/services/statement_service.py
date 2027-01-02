"""Importing statements: read the file, let the user go through it, then add its lines as transactions.

A statement waits in review until it is saved. Saving can be undone, which takes away only what it added.
"""

import csv
import io
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

from sqlalchemy import case, delete, func, select, update
from sqlalchemy.orm import Session, aliased

from app.calculations.card_instalments import without_loans
from app.calculations.narrations import mentions
from app.core.errors import Conflict, InvalidRequest, NotFound
from app.models import AccountEntries, Accounts, StatementImports, StatementLines
from app.schemas.pages import Page, PageRequest, cut
from app.schemas.statements import (
    DuplicateLine,
    DuplicateOut,
    DuplicatesIn,
    Keep,
    LineChoice,
    PrintedLineOut,
    StatementGroup,
    StatementLineOut,
    StatementOut,
)
from app.services import (
    account_service,
    activity_recorder,
    balance_service,
    category_service,
    statement_matcher,
    statement_process,
    statement_reader,
    statement_sorter,
)
from app.services.account_service import CARD
from app.services.contracts import AccountMovement
from app.services.statement_sorter import EXPENSE, INCOME, TRANSFER, Day, Recorded
from app.services.transaction_service import lock_user
from app.utils.dates import today

ZERO = Decimal(0)
DAY = timedelta(days=1)
REVIEW, SAVED = "REVIEW", "SAVED"
ASK, SORTED, KNOWN, IMPORTED, LEFT_OUT = "ASK", "SORTED", "KNOWN", "IMPORTED", "LEFT_OUT"
CHOSEN = "CHOSEN"  # the reason of what the user picked


# ---------- Reading a file ----------


def add(db: Session, user_id: int, account_id: int, name: str, content: bytes, password: str | None) -> StatementOut:
    account = account_service.find(db, user_id, account_id)
    is_card = account.type == CARD
    db.commit()  # hands the connection back while the file is read
    found = statement_process.read(user_id, content, password, is_card)
    table = found.table
    rows = [row for row in table.rows if row.on <= today()]
    in_future = len(table.rows) - len(rows)
    if not rows:
        raise InvalidRequest(statement_reader.IN_FUTURE)
    until, opening, closing = max(row.on for row in rows), table.opening, table.closing
    if account.type == CARD:  # it prints what is owed on its own day, and no balance after each line
        printed_on, due = found.summary.printed_on, found.summary.due
        closing = None if due is None else -due
        until = max(until, printed_on) if printed_on and printed_on <= today() else until
        before = found.summary.before
        opening = -before if before is not None else _due_before(db, account.id, until)
        rows = without_loans(rows, opening, closing, until)
    statement = StatementImports(
        user_id=user_id,
        account_id=account_id,
        file_name=name.strip()[-120:] or "Statement",
        since=min(row.on for row in rows),
        until=until,
        opening_balance=opening,
        closing_balance=closing,
        unread=table.unread + in_future,
        breaks=table.breaks,
        names_account=mentions(found.text, account.last4) if account.last4 else None,
    )
    statement_matcher.fill_missing(account, found, name)
    db.add(statement)
    db.flush()
    sorter = statement_sorter.sorter(db, user_id, account)
    lines = []
    for position, row in enumerate(rows):
        line = StatementLines(
            import_id=statement.id,
            position=position,
            line_date=row.on,
            description=row.text[:500],
            amount=row.amount,
            is_left_out=False,
        )
        sorter.sort(line)
        lines.append(line)
    statement_sorter.mark_duplicates(db, user_id, account, lines)
    db.add_all(lines)
    db.commit()
    return get(db, user_id, statement.id)


def _due_before(db: Session, account_id: int, until: date) -> Decimal | None:
    """What a card had at the end of the month before, when its statement is here."""
    return db.scalar(
        select(StatementImports.closing_balance)
        .where(
            StatementImports.account_id == account_id,
            StatementImports.until.between(until - timedelta(days=33), until - timedelta(days=26)),
        )
        .order_by(StatementImports.id.desc())
        .limit(1)
    )


# ---------- Going through it ----------


def _find(db: Session, user_id: int, statement_id: int) -> StatementImports:
    statement = db.get(StatementImports, statement_id)
    if statement is None or statement.user_id != user_id:
        raise NotFound("Statement not found")
    return statement


def _in_review(db: Session, user_id: int, statement_id: int) -> StatementImports:
    statement = _find(db, user_id, statement_id)
    if statement.status != REVIEW:
        raise Conflict("This statement is saved already. Change its transactions on the page of the account.")
    return statement


def _lines(db: Session, statement_ids: Iterable[int]) -> Sequence[StatementLines]:
    return db.scalars(
        select(StatementLines)
        .where(StatementLines.import_id.in_(list(statement_ids)))
        .order_by(StatementLines.import_id, StatementLines.position)
    ).all()


def _part(line: StatementLines) -> str:
    if line.repeats_id is not None:
        return IMPORTED
    if line.is_left_out:
        return KNOWN if line.same_as else LEFT_OUT
    answer = line.other_account_id if line.kind == TRANSFER else line.category_id
    return SORTED if answer is not None else ASK


def _groups(lines: Iterable[StatementLines]) -> dict[tuple[str, str, bool], list[StatementLines]]:
    groups: dict[tuple[str, str, bool], list[StatementLines]] = {}
    for line in lines:
        groups.setdefault((_part(line), line.payee_key, line.amount > 0), []).append(line)
    return groups


def _can_start_here(statement: StatementImports, account: Accounts) -> bool:
    return (
        statement.status == REVIEW
        and account.type != CARD
        and account.closed_on is None
        and account.opened_on is not None
        and statement.opening_balance is not None
        and not statement.breaks
        and statement.since < account.opened_on
    )


def _off_by(statement: StatementImports, account: Accounts, lines: Sequence[StatementLines]) -> Decimal | None:
    """How far the payments of a card are from what its bill says. A bank account has `breaks` for this."""
    if account.type != CARD or statement.opening_balance is None or statement.closing_balance is None:
        return None
    return statement.closing_balance - statement.opening_balance - sum((line.amount for line in lines), ZERO)


def _out(statement: StatementImports, account: Accounts, lines: Sequence[StatementLines]) -> StatementOut:
    counts = dict.fromkeys((ASK, SORTED, KNOWN, IMPORTED, LEFT_OUT), 0)
    for line in lines:
        counts[_part(line)] += 1
    return StatementOut(
        id=statement.id,
        account_id=account.id,
        account_name=account.name,
        file_name=statement.file_name,
        status=statement.status,
        since=statement.since,
        until=statement.until,
        created_at=statement.created_at,
        lines=len(lines),
        unread=statement.unread,
        breaks=statement.breaks,
        has_balance=statement.closing_balance is not None and account.type != CARD,
        closing_balance=statement.closing_balance,
        names_account=statement.names_account,
        money_in=sum((line.amount for line in lines if line.amount > 0), ZERO),
        money_out=-sum((line.amount for line in lines if line.amount < 0), ZERO),
        asks=sum(1 for part, _, _ in _groups(lines) if part == ASK),
        counts=counts,
        duplicates=sum(1 for line in lines if line.same_as is not None and line.repeats_id is None),
        can_start_here=_can_start_here(statement, account),
        starts_here=statement.old_opened_on is not None,
        account_starts=account.opened_on,
        off_by=_off_by(statement, account, lines),
    )


def get(db: Session, user_id: int, statement_id: int) -> StatementOut:
    statement = _find(db, user_id, statement_id)
    account = account_service.find(db, user_id, statement.account_id)
    return _out(statement, account, _lines(db, [statement.id]))


def list_page(db: Session, user_id: int, account_id: int | None, paging: PageRequest) -> Page[StatementOut]:
    """Those in review first, then the newest."""
    query = select(StatementImports, Accounts).join(Accounts, Accounts.id == StatementImports.account_id)
    query = query.where(StatementImports.user_id == user_id)
    if account_id is not None:
        query = query.where(StatementImports.account_id == account_id)
    total = db.scalar(select(func.count()).select_from(query.with_only_columns(StatementImports.id).subquery()))
    rows = db.execute(
        query.order_by(StatementImports.status, StatementImports.until.desc(), StatementImports.id.desc())
        .limit(paging.limit)
        .offset(paging.offset)
    ).all()
    by_statement: dict[int, list[StatementLines]] = {statement.id: [] for statement, _ in rows}
    for line in _lines(db, by_statement):
        by_statement[line.import_id].append(line)
    items = [_out(statement, account, by_statement[statement.id]) for statement, account in rows]
    return Page(total=total, items=items)


Names = Mapping[int | None, tuple[str | None, str | None]]


def _group(key: str, is_in: bool, lines: Sequence[StatementLines], names: Names) -> StatementGroup:
    first = lines[0]
    is_mixed = len({(line.kind, line.category_id, line.other_account_id) for line in lines}) > 1
    notes_differ = len({line.note for line in lines}) > 1
    main, part_name = (None, None) if is_mixed else names[first.category_id]
    return StatementGroup(
        key=key,
        payee=first.payee,
        is_in=is_in,
        count=len(lines),
        total=abs(sum((line.amount for line in lines), ZERO)),
        since=min(line.line_date for line in lines),
        until=max(line.line_date for line in lines),
        kind=first.kind,
        category_id=None if is_mixed else first.category_id,
        category_name=main,
        subcategory_name=part_name,
        is_mixed=is_mixed,
        note=None if notes_differ else first.note,
        notes_differ=notes_differ,
        other_account_id=None if is_mixed else first.other_account_id,
        reason=first.reason,
        same_as=first.same_as,
        sample=first.description,
    )


def _line(line: StatementLines, names: Names) -> dict[str, object]:
    main, part_name = names[line.category_id]
    return {
        "id": line.id,
        "line_date": line.line_date,
        "description": line.description,
        "amount": line.amount,
        "kind": line.kind,
        "payee": line.payee,
        "category_id": line.category_id,
        "category_name": main,
        "subcategory_name": part_name,
        "other_account_id": line.other_account_id,
        "note": line.note,
        "same_as": line.same_as,
        "is_left_out": line.is_left_out,
    }


def groups(db: Session, user_id: int, statement_id: int, part: str, paging: PageRequest) -> Page[StatementGroup]:
    """One part of a statement by payee, the largest amounts first."""
    statement = _find(db, user_id, statement_id)
    names = category_service.names(db, user_id)
    found = _groups(_lines(db, [statement.id])).items()
    result = [_group(key, is_in, lines, names) for (own, key, is_in), lines in found if own == part]
    result.sort(key=lambda group: (-group.total, group.key))
    return cut(result, paging)


def lines_of(
    db: Session, user_id: int, statement_id: int, part: str, key: str, is_in: bool, paging: PageRequest
) -> Page[StatementLineOut]:
    """The single lines of one group."""
    statement = _find(db, user_id, statement_id)
    names = category_service.names(db, user_id)
    page = cut(_groups(_lines(db, [statement.id])).get((part, key, is_in), []), paging)
    return Page(total=page.total, items=[StatementLineOut(**_line(line, names)) for line in page.items])


def as_printed(db: Session, user_id: int, statement_id: int, paging: PageRequest) -> Page[PrintedLineOut]:
    """Every line, the earliest first, with the balance after it where the bank prints one."""
    statement = _find(db, user_id, statement_id)
    names = category_service.names(db, user_id)
    lines = sorted(_lines(db, [statement.id]), key=lambda line: (line.line_date, line.position))
    by_payee = _groups(lines)
    is_card = account_service.find(db, user_id, statement.account_id).type == CARD
    balance = None if statement.breaks or is_card else statement.opening_balance
    after: dict[int, Decimal | None] = {}
    for line in lines:
        balance = None if balance is None else balance + line.amount
        after[line.id] = balance
    page = cut(lines, paging)
    items = []
    for line in page.items:
        part, is_in = _part(line), line.amount > 0
        group = _group(line.payee_key, is_in, by_payee[part, line.payee_key, is_in], names)
        items.append(PrintedLineOut(**_line(line, names), part=part, balance=after[line.id], group=group))
    return Page(total=page.total, items=items)


def choose(db: Session, user_id: int, statement_id: int, choice: LineChoice) -> int:
    """Keep what the user says about a group or some of its lines. Answers with how many lines changed."""
    statement = _in_review(db, user_id, statement_id)
    if choice.part == IMPORTED:
        raise Conflict("These came with another statement already, so they can't be added a second time.")
    lines = _groups(_lines(db, [statement.id])).get((choice.part, choice.key, choice.is_in), [])
    if choice.line_ids is not None:
        lines = [line for line in lines if line.id in choice.line_ids]
    if not lines:
        raise NotFound("These lines were sorted already. Reload the page.")
    if not choice.remember:  # these choices only matter once the statement is saved
        activity_recorder.stop(db)
    values: dict[str, object] = {}
    if choice.kind is not None:
        kind = INCOME if choice.is_in else EXPENSE
        if choice.kind not in (TRANSFER, kind):
            way = "came in" if choice.is_in else "went out"
            raise InvalidRequest(f"Money that {way} can't be {choice.kind.lower()}")
        if choice.category_id is not None:
            category_service.find(db, user_id, choice.category_id)
        if choice.other_account_id is not None:
            if choice.other_account_id == statement.account_id:
                raise InvalidRequest("Choose another account than the one of this statement")
            account_service.find_open(db, user_id, choice.other_account_id)
        values |= {
            "kind": choice.kind,
            "reason": CHOSEN,
            "category_id": choice.category_id,
            "other_account_id": choice.other_account_id,
        }
        if choice.remember:
            _remember(db, user_id, lines[0], choice)
    if choice.note is not None:
        values["note"] = choice.note.strip() or None
    if choice.is_left_out is not None:
        values["is_left_out"] = choice.is_left_out
    # One statement for all of them, because the database can be far away
    db.execute(update(StatementLines).where(StatementLines.id.in_([line.id for line in lines])).values(values))
    db.commit()
    return len(lines)


def _same_days(lines: Iterable[StatementLines], found: Recorded) -> dict[Day, list[StatementLines]]:
    """The lines that have a duplicate in the app, by day and amount, the earliest first."""
    result: dict[Day, list[StatementLines]] = {}
    for line in sorted(lines, key=lambda line: (line.line_date, line.position)):
        day = statement_sorter.day_of(line)
        if day in found and line.repeats_id is None:
            result.setdefault(day, []).append(line)
    return result


def _kept(lines: Sequence[StatementLines], already: int) -> Keep | None:
    added = sum(not line.is_left_out for line in lines)
    ways: dict[int, Keep] = {len(lines) - already: "STATEMENT", len(lines): "ALL", 0: "RECORDED"}
    return ways.get(added)


def duplicates(db: Session, user_id: int, statement_id: int, paging: PageRequest) -> Page[DuplicateOut]:
    """Lines whose date and amount are in the app already, next to what is there."""
    statement = _in_review(db, user_id, statement_id)
    account = account_service.find(db, user_id, statement.account_id)
    lines = _lines(db, [statement.id])
    found = statement_sorter.recorded(db, user_id, account, lines)
    result = [
        DuplicateOut(
            line_date=day[0],
            amount=day[1],
            recorded=[item.label for item in found[day]],
            lines=[DuplicateLine(id=line.id, payee=line.payee, description=line.description) for line in same],
            keep=_kept(same, len(found[day])),
        )
        for day, same in _same_days(lines, found).items()
    ]
    return cut(result, paging)


def choose_duplicates(db: Session, user_id: int, statement_id: int, details: DuplicatesIn) -> int:
    """Keep what the user says about duplicates. Answers with how many lines will be left out."""
    statement = _in_review(db, user_id, statement_id)
    account = account_service.find(db, user_id, statement.account_id)
    activity_recorder.stop(db)  # this only matters once the statement is saved
    lines = _lines(db, [statement.id])
    found = statement_sorter.recorded(db, user_id, account, lines)
    chosen = {(item.line_date, item.amount): item.keep for item in details.choices}
    left_out: dict[int, bool] = {}
    same_as: dict[int, str] = {}
    for day, same in _same_days(lines, found).items():
        keep = chosen.get(day, details.everything)
        if keep is None:
            continue
        # The lines that repeat something come first, so another payment of that day is the one that is added
        paired = {line.id: text for line, text in statement_sorter.pairs(same, found[day])}
        order = sorted(same, key=lambda line: line.id not in paired)
        drop = {"RECORDED": len(same), "STATEMENT": len(paired), "ALL": 0}[keep]
        for number, line in enumerate(order):
            left_out[line.id] = number < drop
            same_as[line.id] = paired.get(line.id) or next(iter(paired.values()))
    if left_out:
        # One statement for all of them, because the database can be far away
        db.execute(
            update(StatementLines)
            .where(StatementLines.id.in_(left_out))
            .values(is_left_out=case(left_out, value=StatementLines.id), same_as=case(same_as, value=StatementLines.id))
            .execution_options(synchronize_session=False)
        )
        db.commit()
    return sum(left_out.values())


def _remember(db: Session, user_id: int, line: StatementLines, choice: LineChoice) -> None:
    if not line.payee_key:
        raise InvalidRequest("The bank names no payee here, so there is nothing to remember")
    like = AccountEntries(kind=choice.kind, payee=line.payee, payee_key=line.payee_key, category_id=choice.category_id)
    category_service.remember(db, user_id, like, "ALWAYS")


# ---------- Keeping today's balance right ----------


@dataclass
class _Anchor:
    """A day whose balance the user gave, from before the account started with an older statement."""

    statement: StatementImports
    on: date
    balance: Decimal


def _balance(book: balance_service.Book, account_id: int, anchor: _Anchor, gaps: dict[int | None, date]) -> Decimal:
    """The balance of its day, without what later statements make of it: that is what the correction explains.
    A correction counts from the day it is for, wherever it is shown."""
    on = anchor.on
    account = book.accounts[account_id]
    if on < account.opened_on:
        return ZERO
    moved = (item.amount for item in book.movements[account_id] if (_gap_day(item, gaps) or item.day) <= on)
    return account.opening_balance + sum(moved, ZERO) + book.stepped(account_id, min(on, anchor.statement.until))


def _gap_day(item: AccountMovement, gaps: dict[int | None, date]) -> date | None:
    return gaps.get(item.entry_id) if item.entry_id is not None else None


def _anchors(db: Session, user_id: int, account_id: int) -> list[_Anchor]:
    rows = db.scalars(
        select(StatementImports)
        .where(StatementImports.account_id == account_id, StatementImports.old_opened_on.is_not(None))
        .order_by(StatementImports.old_opened_on)
    ).all()
    book = balance_service.book(db, user_id) if rows else None
    days = [(row, row.old_opened_on - DAY) for row in rows]
    gaps = {row.correction_id: on for row, on in days}
    found = [_Anchor(row, on, ZERO) for row, on in days]
    for anchor in found:
        anchor.balance = _balance(book, account_id, anchor, gaps)
    return found


def _gap_end(db: Session, book: balance_service.Book, anchor: _Anchor, gaps: dict[int | None, date]) -> date:
    """The first transaction after the statement and those that follow it. Until then the balance stays."""
    statement = anchor.statement
    end, closing = statement.until, statement.closing_balance
    saved = db.scalars(
        select(StatementImports)
        .where(
            StatementImports.account_id == statement.account_id,
            StatementImports.status == SAVED,
            StatementImports.since <= anchor.on,
        )
        .order_by(StatementImports.since, StatementImports.until)
    )
    for other in saved:
        follows = other.since <= end + DAY or (closing is not None and other.opening_balance == closing)
        if follows and other.until > end:
            end, closing = other.until, other.closing_balance
    later = (item.on for item in book.movements[statement.account_id] if item.on > end and _gap_day(item, gaps) is None)
    return min(min(later, default=max(end, anchor.on) + DAY), today())


def _hold(db: Session, user_id: int, account_id: int, anchors: Sequence[_Anchor]) -> None:
    """Months without a statement leave a gap. One visible correction fills it, and shrinks as they are imported."""
    for anchor in anchors:
        db.flush()
        book = balance_service.book(db, user_id)
        gaps = {item.statement.correction_id: item.on for item in anchors if item.statement.correction_id}
        difference = anchor.balance - _balance(book, account_id, anchor, gaps)
        found = anchor.statement.correction_id and db.get(AccountEntries, anchor.statement.correction_id)
        amount = (found.amount if found else ZERO) + difference
        if amount:
            found = found or AccountEntries(
                user_id=user_id,
                account_id=account_id,
                kind="CORRECTION",
                note="Months without a statement",
                source="STATEMENT",
            )
            found.amount, found.entry_date = amount, _gap_end(db, book, anchor, gaps)
            db.add(found)
            db.flush()
            anchor.statement.correction_id = found.id
        elif found:
            anchor.statement.correction_id = None
            db.flush()
            db.delete(found)
    db.flush()


# ---------- Saving and undoing ----------


def _entry(statement: StatementImports, line: StatementLines) -> AccountEntries:
    is_in = line.amount > 0
    entry = AccountEntries(
        user_id=statement.user_id,
        account_id=statement.account_id,
        kind=line.kind,
        entry_date=line.line_date,
        amount=abs(line.amount),
        note=line.note,
        source="STATEMENT",
    )
    if line.kind == TRANSFER:
        own, other = statement.account_id, line.other_account_id
        entry.account_id, entry.to_account_id = (other, own) if is_in else (own, other)
    else:
        entry.payee, entry.payee_key, entry.category_id = line.payee, line.payee_key or None, line.category_id
    return entry


def save(db: Session, user_id: int, statement_id: int, start_here: bool) -> StatementOut:
    """Adds the lines as transactions. Those without a category are added without one."""
    lock_user(db, user_id)
    statement = _in_review(db, user_id, statement_id)
    db.refresh(statement)
    if statement.status != REVIEW:
        raise Conflict("This statement is saved already")
    account = account_service.find_open(db, user_id, statement.account_id)
    if start_here and not _can_start_here(statement, account):
        raise Conflict(f"{account.name} can't start with this statement")
    lines = _lines(db, [statement.id])
    # Something may have been added since the file was read. What the user chose about duplicates stays.
    statement_sorter.mark_duplicates(db, user_id, account, lines)

    anchors = _anchors(db, user_id, account.id)
    said = balance_service.corrected(db, user_id, account.id)
    if start_here:
        statement.old_opening_balance, statement.old_opened_on = account.opening_balance, account.opened_on
        anchors.append(_Anchor(statement, account.opened_on - DAY, account.opening_balance))
        account.opening_balance, account.opened_on = statement.opening_balance, statement.since
    added = {}
    for line in lines:
        # A transfer needs both accounts. Counting it as spending instead would count that money twice.
        if line.kind == TRANSFER and line.other_account_id is None:
            line.is_left_out = True
        if not line.is_left_out:
            added[line.id] = _entry(statement, line)
    db.add_all(added.values())
    db.flush()
    if added:
        entry_ids = {line_id: entry.id for line_id, entry in added.items()}
        db.execute(
            update(StatementLines)
            .where(StatementLines.id.in_(entry_ids))
            .values(entry_id=case(entry_ids, value=StatementLines.id))
            .execution_options(synchronize_session=False)
        )
    statement.status, statement.saved_at = SAVED, datetime.now(timezone.utc)
    _hold(db, user_id, account.id, sorted(anchors, key=lambda item: item.on))
    balance_service.hold(db, user_id, account.id, said)
    db.commit()
    return get(db, user_id, statement.id)


def _pass_on(db: Session, statement: StatementImports) -> set[int | None]:
    """What another saved statement has too stays, and belongs to that one from now on. Answers with those entries.

    A few statements for all lines together, because the database can be far away.
    """
    gone, other = aliased(StatementLines), aliased(StatementLines)
    ids = select(gone.id).where(gone.import_id == statement.id)
    heirs = (
        select(other.repeats_id.label("gone_id"), func.min(other.id).label("id"))
        .join(StatementImports, StatementImports.id == other.import_id)
        .where(StatementImports.status == SAVED, other.repeats_id.in_(ids))
        .group_by(other.repeats_id)
        .subquery()
    )
    heir_file = (
        select(StatementImports.file_name)
        .join(other, other.import_id == StatementImports.id)
        .where(other.id == heirs.c.id)
        .scalar_subquery()
    )
    line = StatementLines
    without_sync = {"synchronize_session": False}
    db.execute(
        update(line)
        .where(line.repeats_id == heirs.c.gone_id, line.id != heirs.c.id)
        .values(repeats_id=heirs.c.id, same_as=heir_file),
        execution_options=without_sync,
    )
    taken = ("entry_id", "is_left_out", "same_as", "kind", "payee", "payee_key", "category_id", "reason", "note")
    passed_on = db.scalars(
        update(line)
        .where(line.id == heirs.c.id, gone.id == heirs.c.gone_id)
        .values({name: getattr(gone, name) for name in (*taken, "other_account_id")} | {"repeats_id": None})
        .returning(line.entry_id),
        execution_options=without_sync,
    ).all()
    db.execute(  # reviews that nothing else covers any more
        update(line).where(line.repeats_id.in_(ids)).values(repeats_id=None, same_as=None, is_left_out=False),
        execution_options=without_sync,
    )
    return {None, *passed_on}


def remove(db: Session, user_id: int, statement_id: int) -> None:
    """Throws away a review, or takes back what only this saved statement has."""
    lock_user(db, user_id)
    statement = _find(db, user_id, statement_id)
    account = account_service.find(db, user_id, statement.account_id)
    anchors = _anchors(db, user_id, account.id)
    said = balance_service.corrected(db, user_id, account.id)
    passed_on = _pass_on(db, statement)
    added = [line.entry_id for line in _lines(db, [statement.id]) if line.entry_id not in passed_on]
    added.append(statement.correction_id)
    if statement.old_opened_on is not None:
        starts = (statement.since, statement.opening_balance)
        before = (statement.old_opened_on, statement.old_opening_balance)
        earlier = next((item.statement for item in anchors if _started(item.statement) == starts), None)
        if (account.opened_on, account.opening_balance) == starts:
            account.opened_on, account.opening_balance = before
        elif earlier is not None:  # an even older statement took over the start, so it also takes over this gap
            added.append(earlier.correction_id)
            earlier.correction_id = None
            earlier.old_opened_on, earlier.old_opening_balance = before
            anchors = [item for item in anchors if item.statement is not earlier]
            for item in anchors:
                if item.statement is statement:
                    item.statement = earlier
    anchors = [item for item in anchors if item.statement is not statement]
    db.flush()
    db.delete(statement)
    db.flush()
    db.execute(delete(AccountEntries).where(AccountEntries.id.in_([item for item in added if item is not None])))
    db.expire_all()
    _hold(db, user_id, account.id, [item for item in anchors if item.on >= account.opened_on])
    balance_service.hold(db, user_id, account.id, said)
    db.commit()


def _started(statement: StatementImports) -> tuple[date | None, Decimal | None]:
    """What the account started with before this statement."""
    return statement.old_opened_on, statement.old_opening_balance


# ---------- Taking a statement out ----------


def _safe(text: str) -> str:
    """A spreadsheet would run a text that starts with one of these as a formula."""
    return f"'{text}" if text[:1] in ("=", "+", "-", "@", "\t", "\r") else text


def export(db: Session, user_id: int, account_id: int, since: date | None, until: date | None) -> str:
    """Everything that went in and out of an account as CSV, oldest first, with the balance after each."""
    account = account_service.find(db, user_id, account_id)
    if since and until and since > until:
        raise InvalidRequest("The first day of the period is after the last one")
    names = category_service.names(db, user_id)
    entries = {entry.id: entry for entry in db.scalars(select(AccountEntries).where(AccountEntries.user_id == user_id))}
    file = io.StringIO()
    writer = csv.writer(file)
    writer.writerow(["Date", "Description", "Category", "Subcategory", "Note", "Money out", "Money in", "Balance"])
    book = balance_service.book(db, user_id)
    for item, balance in book.running(account.id):
        if (since and item.on < since) or (until and item.on > until):
            continue
        entry = entries.get(item.entry_id)
        main, part_name = names[entry.category_id] if entry else ("Investment", None)
        writer.writerow(
            [
                item.on.isoformat(),
                _safe(item.label),
                _safe(main or ""),
                _safe(part_name or ""),
                _safe((entry and entry.note) or ""),
                -item.amount if item.amount < 0 else "",
                item.amount if item.amount > 0 else "",
                balance,
            ]
        )
    return file.getvalue()

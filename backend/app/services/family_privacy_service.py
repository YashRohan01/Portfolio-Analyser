"""What each user lets their family see: of every investment, and of every transaction in it.

Something is shown until its owner decides otherwise. HIDDEN keeps what it is to themselves, and its amount still counts
in the family's totals. LEFT_OUT keeps the amount to themselves too. Where an investment and one of its transactions
differ, the stricter of the two counts. The user's own portfolio never changes.

A choice is for everybody, or for one person. What is chosen for a person counts instead of what is chosen for everybody
about the same investment or transaction. Whoever has no choice of their own, also somebody who joins later, sees what
everybody sees.
"""

from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass, field
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.errors import NotFound
from app.models import FamilyPrivacy, InvestmentEntries, Investments, Stocks, StockTransactions, Transactions
from app.schemas.families import (
    HeldKind,
    MemberLevel,
    PrivacyIn,
    PrivacyPage,
    PrivateHolding,
    PrivateTransaction,
    PrivateTransactionPage,
)
from app.schemas.ids import RowId
from app.schemas.pages import PageRequest, cut
from app.services import family_service, holding_service, investment_service, portfolio_service, stock_service
from app.services.contracts import Position, Visibility
from app.services.family_service import Member
from app.services.investment_types import TYPES
from app.services.investment_valuation import trade_amount
from app.services.transaction_service import lock_user

ZERO = Decimal(0)
OWN_KINDS = {holding_service.ASSET_TYPE: "Mutual funds", stock_service.ASSET_TYPE: "Stocks and ETFs"}
SHOWN = Visibility.SHOWN
MOVES_MONEY = ("DEPOSIT", "WITHDRAW", "BUY", "SELL", "INCOME")


@dataclass
class Choice:
    """What was chosen for one investment and for its transactions, by their numbers."""

    whole: Visibility = SHOWN
    transactions: dict[int, Visibility] = field(default_factory=dict)

    def of(self, transaction: int) -> Visibility:
        return max(self.whole, self.transactions.get(transaction, SHOWN))


Key = tuple[str, str]  # the type of asset and the ref of a Position
Choices = dict[Key, Choice]
NOTHING = Choice()
Levels = dict[tuple[Key, int | None], Visibility]  # of an investment, or of one transaction in it
EVERYBODY = None


def choices_of(db: Session, user_ids: Iterable[int], viewer_id: int | None = EVERYBODY) -> dict[int, Choices]:
    """What these users let somebody see, with one trip to the database."""
    return {user_id: _seen_by(found, viewer_id) for user_id, found in _chosen(db, user_ids).items()}


def _seen_by(chosen: dict[int | None, Levels], viewer_id: int | None) -> Choices:
    result: Choices = defaultdict(Choice)
    for (key, transaction), level in {**chosen.get(EVERYBODY, {}), **chosen.get(viewer_id, {})}.items():
        if level == SHOWN:
            continue
        if transaction is None:
            result[key].whole = level
        else:
            result[key].transactions[transaction] = level
    return dict(result)


def _chosen(db: Session, user_ids: Iterable[int]) -> dict[int, dict[int | None, Levels]]:
    """Every choice of these users, by the person it is for."""
    stock_id = func.coalesce(FamilyPrivacy.stock_id, StockTransactions.stock_id)
    investment_id = func.coalesce(FamilyPrivacy.investment_id, InvestmentEntries.investment_id)
    rows = db.execute(
        select(
            FamilyPrivacy,
            func.coalesce(FamilyPrivacy.scheme_code, Transactions.scheme_code),
            Stocks.symbol,
            Investments.public_id,
        )
        .outerjoin(Transactions, Transactions.id == FamilyPrivacy.transaction_id)
        .outerjoin(StockTransactions, StockTransactions.id == FamilyPrivacy.stock_transaction_id)
        .outerjoin(Stocks, Stocks.id == stock_id)
        .outerjoin(InvestmentEntries, InvestmentEntries.id == FamilyPrivacy.entry_id)
        .outerjoin(Investments, Investments.id == investment_id)
        .where(FamilyPrivacy.user_id.in_(list(user_ids)))
    )
    result: dict[int, dict[int | None, Levels]] = defaultdict(lambda: defaultdict(dict))
    for row, scheme_code, symbol, public_id in rows:
        if scheme_code is not None:
            key = holding_service.ASSET_TYPE, str(scheme_code)
        elif symbol is not None:
            key = stock_service.ASSET_TYPE, symbol
        else:
            key = investment_service.ASSET_TYPE, public_id
        transaction = row.transaction_id or row.stock_transaction_id or row.entry_id
        result[row.user_id][row.viewer_id][key, transaction] = Visibility[row.level]
    return result


def parts(position: Position, choices: Choices) -> dict[Visibility, Position]:
    """A holding, divided by how much of it the family sees."""
    choice = choices.get((position.asset_type, position.ref), NOTHING)
    if not choice.transactions or position.parted is None:
        return {choice.whole: position}
    return position.parted(choice.of)


# ---------- What the user sees of their own choices ----------


@dataclass
class _Seen:
    """What the user chose, for the person that was asked for, for everybody and for each of the others."""

    asked: Choices
    by_all: Choices
    by_member: dict[str, Choices]  # by public id


def _seen(db: Session, user_id: int, member_id: str | None) -> _Seen:
    others = _others(db, user_id)
    viewer = EVERYBODY if member_id is None else _one_of(others, member_id).user.id
    chosen = _chosen(db, [user_id]).get(user_id, {})
    return _Seen(
        _seen_by(chosen, viewer),
        _seen_by(chosen, EVERYBODY),
        {member.row.public_id: _seen_by(chosen, member.user.id) for member in others if member.user.id in chosen},
    )


def _others(db: Session, user_id: int) -> list[Member]:
    """Who else is in the family. Nobody, for somebody who isn't in one yet."""
    mine = family_service.membership(db, user_id)
    people = family_service.members(db, mine.family_id) if mine else []
    return [member for member in people if member.user.id != user_id]


def _one_of(others: list[Member], member_id: str) -> Member:
    for member in others:
        if member.row.public_id == member_id:
            return member
    raise NotFound("This person is not in your family")


def _kind_of(position: Position) -> HeldKind:
    if position.asset_type == investment_service.ASSET_TYPE:
        kind = TYPES[position.groups["type"]]
        return HeldKind(key=kind.key, name=kind.short)
    return HeldKind(key=position.asset_type, name=OWN_KINDS[position.asset_type])


def holdings(
    db: Session,
    user_id: int,
    paging: PageRequest,
    text: str = "",
    level: str | None = None,
    kind: str | None = None,
    member_id: str | None = None,
) -> PrivacyPage:
    """Everything the user has, by name, or one kind of it. `level` keeps those of which some or all has it."""
    seen = _seen(db, user_id, member_id)
    positions = [(position, _kind_of(position)) for position in portfolio_service.positions(db, user_id)]
    names = {held.key: held for _, held in positions}
    everything = [(_row(position, seen), held.key) for position, held in positions]
    of_kind = [row for row, key in everything if kind in (None, key)]
    words = text.lower().split()
    found = [
        row
        for row, levels in of_kind
        if (level is None or Visibility[level] in levels) and all(word in row.name.lower() for word in words)
    ]
    found.sort(key=lambda row: (not row.is_open, row.name.lower()))
    page = cut(found, paging)
    sums = {
        name: sum((getattr(row, name) for (row, _), _ in everything), ZERO) for name in ("shown", "hidden", "left_out")
    }
    kinds = [names[key] for key in (*OWN_KINDS, *TYPES) if key in names]
    return PrivacyPage(total=page.total, items=page.items, kinds=kinds, held=len(of_kind), **sums)


def _row(position: Position, seen: _Seen) -> tuple[PrivateHolding, set[Visibility]]:
    key = position.asset_type, position.ref
    choice, for_all = seen.asked.get(key, NOTHING), seen.by_all.get(key, NOTHING)
    divided = parts(position, seen.asked)
    worth = {level.name.lower(): divided[level].value if level in divided else ZERO for level in Visibility}
    theirs = {member_id: choices.get(key, NOTHING) for member_id, choices in seen.by_member.items()}
    row = PrivateHolding(
        asset_type=position.asset_type,
        ref=position.ref,
        name=position.name,
        category=portfolio_service.category_of(position),
        issuer=position.groups.get("issuer"),
        is_open=position.is_open,
        value=position.value,
        level=choice.whole.name,
        kept_transactions=len(choice.transactions),
        by_transaction=position.parted is not None,
        level_for_all=for_all.whole.name,
        differs=[
            MemberLevel(member_id=member_id, level=their.whole.name)
            for member_id, their in theirs.items()
            if their != for_all
        ],
        **worth,
    )
    return row, set(divided)


def transactions(
    db: Session, user_id: int, asset_type: str, ref: str, paging: PageRequest, member_id: str | None = None
) -> PrivateTransactionPage:
    """The transactions of one investment, newest first."""
    if asset_type == holding_service.ASSET_TYPE:
        table, on = Transactions, Transactions.txn_date
        mine = [
            Transactions.user_id == user_id,
            Transactions.scheme_code == (int(ref) if ref.isdecimal() and len(ref) < 10 else -1),
        ]
    elif asset_type == stock_service.ASSET_TYPE:
        table, on = StockTransactions, StockTransactions.trade_date
        stock_id = select(Stocks.id).where(Stocks.symbol == ref).scalar_subquery()
        mine = [StockTransactions.user_id == user_id, StockTransactions.stock_id == stock_id]
    elif asset_type == investment_service.ASSET_TYPE:
        table, on = InvestmentEntries, InvestmentEntries.entry_date
        owned = select(Investments.id).where(Investments.user_id == user_id, Investments.public_id == ref)
        mine = [InvestmentEntries.investment_id == owned.scalar_subquery(), InvestmentEntries.kind.in_(MOVES_MONEY)]
    else:
        raise NotFound("Unknown type of investment")
    rows = db.execute(
        select(table, func.count().over())
        .where(*mine)
        .order_by(on.desc(), table.id.desc())
        .limit(paging.limit)
        .offset(paging.offset)
    ).all()
    seen, key = _seen(db, user_id, member_id), (asset_type, ref)
    return PrivateTransactionPage(
        total=rows[0][1] if rows else 0,
        items=[_transaction(row, key, seen) for row, _ in rows],
        level=seen.asked.get(key, NOTHING).whole.name,
    )


def _transaction(
    row: Transactions | StockTransactions | InvestmentEntries, key: Key, seen: _Seen
) -> PrivateTransaction:
    def level_in(choices: Choices) -> str:
        return choices.get(key, NOTHING).transactions.get(row.id, SHOWN).name

    for_all = level_in(seen.by_all)
    theirs = {member_id: level_in(choices) for member_id, choices in seen.by_member.items()}
    same = {
        "id": RowId.of(row.__tablename__, row.id),
        "level": level_in(seen.asked),
        "level_for_all": for_all,
        "differs": [MemberLevel(member_id=who, level=level) for who, level in theirs.items() if level != for_all],
        "label": None,
        "is_sip": False,
        "monthly": False,
    }
    if isinstance(row, InvestmentEntries):
        amount = trade_amount(row) if row.kind in ("BUY", "SELL") else row.amount
        same |= {"label": row.label, "monthly": row.monthly}
        return PrivateTransaction(**same, what=row.kind, on=row.entry_date, amount=amount, units=row.quantity)
    same["is_sip"] = row.sip_id is not None
    if isinstance(row, Transactions):
        return PrivateTransaction(**same, what=row.txn_type, on=row.txn_date, amount=row.amount, units=row.units)
    amount = stock_service.amount_of(row)
    return PrivateTransaction(**same, what=row.txn_type, on=row.trade_date, amount=amount, units=row.quantity)


# ---------- Choosing ----------


def _held_funds(db: Session, user_id: int, scheme_codes: set[int]) -> set[int]:
    mine = Transactions.user_id == user_id, Transactions.scheme_code.in_(scheme_codes)
    return set(db.scalars(select(Transactions.scheme_code).where(*mine).distinct())) if scheme_codes else set()


def _held_stocks(db: Session, user_id: int, symbols: set[str]) -> set[int]:
    if not symbols:
        return set()
    traded = select(StockTransactions.stock_id).where(StockTransactions.user_id == user_id)
    return set(db.scalars(select(Stocks.id).where(Stocks.symbol.in_(symbols), Stocks.id.in_(traded))))


def choose(db: Session, user_id: int, details: PrivacyIn) -> None:
    """The ids of rows are known to be the user's own by now. Funds and stocks belong to nobody, so they are checked."""
    lock_user(db, user_id)
    viewer_id = EVERYBODY
    if details.member_id is not None:
        viewer_id = _one_of(_others(db, user_id), details.member_id).user.id
    funds = _held_funds(db, user_id, set(details.scheme_codes))
    stocks = _held_stocks(db, user_id, set(details.symbols))
    if len(funds) != len(set(details.scheme_codes)) or len(stocks) != len(set(details.symbols)):
        raise NotFound("You don't have this investment")
    ids = {
        "scheme_code": funds,
        "stock_id": stocks,
        "investment_id": set(details.investment_ids),
        "transaction_id": set(details.transaction_ids),
        "stock_transaction_id": set(details.stock_transaction_ids),
        "entry_id": set(details.entry_ids),
    }
    wanted = [(column, value) for column, values in ids.items() for value in sorted(values)]
    rows: dict[int | None, dict[tuple[str, int], FamilyPrivacy]] = defaultdict(dict)
    for row in db.scalars(select(FamilyPrivacy).where(FamilyPrivacy.user_id == user_id)):
        column = next(name for name in ids if getattr(row, name) is not None)
        rows[row.viewer_id][column, getattr(row, column)] = row
    for thing in wanted:
        for_all = rows[EVERYBODY].get(thing) if viewer_id is not EVERYBODY else None
        row = rows[viewer_id].get(thing)
        if details.level == (for_all.level if for_all else SHOWN.name):  # the same as without a choice
            if row:
                db.delete(row)
        elif row:
            row.level = details.level
        else:
            column, value = thing
            db.add(FamilyPrivacy(user_id=user_id, viewer_id=viewer_id, level=details.level, **{column: value}))
    db.commit()

"""What each user lets their family see: of every investment, and of every transaction in it.

Something is shown until its owner decides otherwise. HIDDEN keeps what it is to themselves, and its amount still counts
in the family's totals. LEFT_OUT keeps the amount to themselves too. Where an investment and one of its transactions
differ, the stricter of the two counts. The user's own portfolio never changes.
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
    PrivacyIn,
    PrivacyPage,
    PrivateHolding,
    PrivateTransaction,
    PrivateTransactionPage,
)
from app.schemas.ids import RowId
from app.schemas.pages import PageRequest, cut
from app.services import holding_service, investment_service, portfolio_service, stock_service
from app.services.contracts import Position, Visibility
from app.services.investment_valuation import trade_amount
from app.services.transaction_service import lock_user

ZERO = Decimal(0)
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


def choices_of(db: Session, user_ids: Iterable[int]) -> dict[int, Choices]:
    """What these users chose, with one trip to the database."""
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
    result: dict[int, Choices] = defaultdict(lambda: defaultdict(Choice))
    for row, scheme_code, symbol, public_id in rows:
        if scheme_code is not None:
            key = holding_service.ASSET_TYPE, str(scheme_code)
        elif symbol is not None:
            key = stock_service.ASSET_TYPE, symbol
        else:
            key = investment_service.ASSET_TYPE, public_id
        choice, level = result[row.user_id][key], Visibility[row.level]
        transaction = row.transaction_id or row.stock_transaction_id or row.entry_id
        if transaction is None:
            choice.whole = level
        else:
            choice.transactions[transaction] = level
    return {user_id: dict(found) for user_id, found in result.items()}


def parts(position: Position, choices: Choices) -> dict[Visibility, Position]:
    """A holding, divided by how much of it the family sees."""
    choice = choices.get((position.asset_type, position.ref), NOTHING)
    if not choice.transactions or position.parted is None:
        return {choice.whole: position}
    return position.parted(choice.of)


# ---------- What the user sees of their own choices ----------


def holdings(db: Session, user_id: int, paging: PageRequest, text: str = "", level: str | None = None) -> PrivacyPage:
    """Everything the user has, by name. `level` keeps those of which some or all has it."""
    choices = choices_of(db, [user_id]).get(user_id, {})
    everything = [_row(position, choices) for position in portfolio_service.positions(db, user_id)]
    words = text.lower().split()
    found = [
        row
        for row, levels in everything
        if (level is None or Visibility[level] in levels) and all(word in row.name.lower() for word in words)
    ]
    found.sort(key=lambda row: (not row.is_open, row.name.lower()))
    page = cut(found, paging)
    sums = {name: sum((getattr(row, name) for row, _ in everything), ZERO) for name in ("shown", "hidden", "left_out")}
    return PrivacyPage(total=page.total, items=page.items, held=len(everything), **sums)


def _row(position: Position, choices: Choices) -> tuple[PrivateHolding, set[Visibility]]:
    choice = choices.get((position.asset_type, position.ref), NOTHING)
    divided = parts(position, choices)
    worth = {level.name.lower(): divided[level].value if level in divided else ZERO for level in Visibility}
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
        **worth,
    )
    return row, set(divided)


def transactions(db: Session, user_id: int, asset_type: str, ref: str, paging: PageRequest) -> PrivateTransactionPage:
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
    choice = choices_of(db, [user_id]).get(user_id, {}).get((asset_type, ref), NOTHING)
    return PrivateTransactionPage(
        total=rows[0][1] if rows else 0,
        items=[_transaction(row, choice) for row, _ in rows],
        level=choice.whole.name,
    )


def _transaction(row: Transactions | StockTransactions | InvestmentEntries, choice: Choice) -> PrivateTransaction:
    same = {
        "id": RowId.of(row.__tablename__, row.id),
        "level": choice.transactions.get(row.id, SHOWN).name,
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
    funds = _held_funds(db, user_id, set(details.scheme_codes))
    stocks = _held_stocks(db, user_id, set(details.symbols))
    if len(funds) != len(set(details.scheme_codes)) or len(stocks) != len(set(details.symbols)):
        raise NotFound("You don't have this investment")
    wanted = {
        "scheme_code": funds,
        "stock_id": stocks,
        "investment_id": set(details.investment_ids),
        "transaction_id": set(details.transaction_ids),
        "stock_transaction_id": set(details.stock_transaction_ids),
        "entry_id": set(details.entry_ids),
    }
    for row in db.scalars(select(FamilyPrivacy).where(FamilyPrivacy.user_id == user_id)).all():
        column = next(name for name in wanted if getattr(row, name) is not None)
        if getattr(row, column) not in wanted[column]:
            continue
        wanted[column].discard(getattr(row, column))
        if details.level == SHOWN.name:
            db.delete(row)
        else:
            row.level = details.level
    if details.level != SHOWN.name:
        db.add_all(
            FamilyPrivacy(user_id=user_id, level=details.level, **{column: value})
            for column, values in wanted.items()
            for value in sorted(values)
        )
    db.commit()

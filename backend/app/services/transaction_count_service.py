"""Merges the lists behind the tabs of the transactions page into the number found in each."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.schemas.narrowing import Narrowing
from app.schemas.transactions import TransactionCounts
from app.services import entry_service, investment_transaction_service, stock_service, transaction_service


def counts(db: Session, user_id: int, asked: Narrowing) -> TransactionCounts:
    queries = {  # sent as one, because each trip to the database takes a while
        "bank": entry_service.count(user_id, asked),
        "funds": transaction_service.count(user_id, asked),
        "stocks": stock_service.count(user_id, asked, "STOCK"),
        "etfs": stock_service.count(user_id, asked, "ETF"),
    }
    found = db.execute(select(*(query.scalar_subquery().label(name) for name, query in queries.items()))).one()
    fixed_deposits, other_assets = investment_transaction_service.counts(db, user_id, asked)
    return TransactionCounts(**found._mapping, fixed_deposits=fixed_deposits, other_assets=other_assets)

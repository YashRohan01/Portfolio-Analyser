"""The database engine and the per-request session.

The database can be far away: from India to Seoul and back takes about 0.13 seconds, whatever is asked. So what
counts is how often a request goes there, not how much it asks at once.
"""

import time
from collections.abc import Iterator
from typing import Any

from sqlalchemy import create_engine, event
from sqlalchemy.exc import DisconnectionError
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import settings

# A connection that was used a moment ago still works. Asking first would cost every request one more trip.
TRUSTED_SECONDS = 10

# Where a request keeps the stock prices it has read. Only a request, because a job should see new ones.
MARKET = "market"

engine = create_engine(
    settings.sqlalchemy_url,
    # Kept open, because a new connection takes many trips. Supabase's session pooler allows 15 for all programs
    # together, so two of them fit while they are idle.
    pool_size=7,
    max_overflow=8,
    # Changes to many rows travel together instead of one by one
    executemany_mode="values_plus_batch",
)


@event.listens_for(engine, "checkin")
def _note_time(_: Any, record: Any) -> None:
    record.info["used_at"] = time.monotonic()


@event.listens_for(engine, "checkout")
def _check_idle(connection: Any, record: Any, _: Any) -> None:
    """The pool opens another connection when this one was closed in the meantime."""
    used_at = record.info.get("used_at")
    if used_at is None or time.monotonic() - used_at < TRUSTED_SECONDS:
        return
    try:
        engine.dialect.do_ping(connection)
    except engine.dialect.loaded_dbapi.Error as exc:
        raise DisconnectionError() from exc


SessionLocal = sessionmaker(autoflush=False, bind=engine)


def get_db() -> Iterator[Session]:
    # What was just saved needn't be read again to answer with it. Jobs run longer, so theirs is read again.
    db = SessionLocal(expire_on_commit=False, info={MARKET: {}})
    try:
        yield db
    finally:
        db.close()

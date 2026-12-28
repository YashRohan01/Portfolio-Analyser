"""The database engine and the per-request session.

The database can be far away: from India to Seoul and back takes about 0.13 seconds, whatever is asked. So what
counts is how often a request goes there, not how much it asks at once.
"""

import time
from collections.abc import Callable, Iterator
from contextvars import ContextVar
from typing import Any

from sqlalchemy import create_engine, event
from sqlalchemy.exc import DisconnectionError, OperationalError
from sqlalchemy.orm import Session, sessionmaker

from app.core import watching
from app.core.config import settings

# A connection that was used a moment ago still works. Asking first would cost every request one more trip.
TRUSTED_SECONDS = 10

# Set while a query goes out that can be asked again if the connection turns out to be lost
_unchecked: ContextVar[bool] = ContextVar("unchecked", default=False)

# Where a request keeps the stock prices it has read. Only a request, because a job should see new ones.
MARKET = "market"
# And the two versions of the user's data (see DataVersions)
DATA_VERSION = "data_version"
# And the public ids of the rows it has read, by table and number
READ = "read"

MOST = settings.DB_CONNECTIONS // settings.WEB_CONCURRENCY  # for this process
# How many requests of this process work at a time. The others wait without a thread, so one that is done always finds
# a thread to write its answer and give its connection back. A few more than connections, for voice, which hands its
# connection back while the models are working.
REQUESTS = MOST + 3
THREADS = REQUESTS + 3  # a few more for what needs no database

engine = create_engine(
    settings.sqlalchemy_url,
    # They are opened when they are needed and then stay open, because opening one takes many trips
    pool_size=MOST,
    max_overflow=0,
    # Longer than this, and saying that Kosh is busy is better than to let somebody wait
    pool_timeout=10,
    # The one used last first, because it surely works. The operating system notices when the others are lost.
    pool_use_lifo=True,
    connect_args={"connect_timeout": 10, "keepalives_idle": 60, "keepalives_interval": 10, "keepalives_count": 3},
    # Changes to many rows travel together instead of one by one
    executemany_mode="values_plus_batch",
)


watching.watch(engine)


@event.listens_for(engine, "checkin")
def _note_time(_: Any, record: Any) -> None:
    record.info["used_at"] = time.monotonic()


@event.listens_for(engine, "checkout")
def _check_idle(connection: Any, record: Any, _: Any) -> None:
    """The pool opens another connection when this one was closed in the meantime."""
    used_at = record.info.get("used_at")
    if _unchecked.get() or used_at is None or time.monotonic() - used_at < TRUSTED_SECONDS:
        return
    try:
        engine.dialect.do_ping(connection)
    except engine.dialect.loaded_dbapi.Error as exc:
        raise DisconnectionError() from exc


def open_ahead() -> None:
    """Opening a connection takes many trips, so some are there before the first person comes."""
    try:
        opened = [engine.connect() for _ in range(max(1, MOST // 3))]
    except OperationalError:
        return  # the first request says it in words
    for connection in opened:
        connection.close()


SessionLocal = sessionmaker(autoflush=False, bind=engine)


def ask_once[Answer](db: Session, question: Callable[[Session], Answer]) -> Answer:
    """The first query of a request, in exactly one trip.

    Without a transaction, because BEGIN is a trip of its own. What comes afterwards is in one as usual. (SQLAlchemy's
    own AUTOCOMMIT makes psycopg2 send a setting first, which is a trip too.) And without asking first whether the
    connection still works: if it doesn't, the same question goes to another one.
    """
    unchecked = _unchecked.set(True)
    try:
        return _ask(db, question)
    except OperationalError as error:
        if not error.connection_invalidated:
            raise
        db.rollback()
    finally:
        _unchecked.reset(unchecked)
    return _ask(db, question)


def _ask[Answer](db: Session, question: Callable[[Session], Answer]) -> Answer:
    connection = db.connection().connection.driver_connection
    connection.autocommit = True
    try:
        answer = question(db)
    finally:
        if not connection.closed:
            connection.autocommit = False
    db.commit()
    return answer


def get_db() -> Iterator[Session]:
    # What was just saved needn't be read again to answer with it. Jobs run longer, so theirs is read again.
    db = SessionLocal(expire_on_commit=False, info={MARKET: {}, READ: {}})
    try:
        yield db
    finally:
        db.close()

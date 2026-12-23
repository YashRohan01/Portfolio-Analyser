"""Says who is acting, so that the database writes down what they change (see the triggers in the migration).

Every endpoint of a router with PublicIdRoute that isn't a GET is recorded without any code of its own. A job that
changes a user's rows on its own does it inside `by_app`. A new table joins with SELECT track_activity('its_name')
in its migration, and gets its words in activity_words.py.
"""

import json
import secrets
from collections.abc import Iterator
from contextlib import contextmanager

from sqlalchemy import Connection, event, text
from sqlalchemy.orm import Session

from app.db.session import SessionLocal

USER, APP, UNDO, PUT_BACK = "USER", "APP", "UNDO", "PUT_BACK"
STATE = "activity"
# Ends with the transaction, so a pooled connection never keeps it
SET = text("SELECT set_config('kosh.activity', :value, true)")


@event.listens_for(SessionLocal, "after_begin")
def _tell_new_transaction(session: Session, _, connection: Connection) -> None:
    if value := session.info.get(STATE):
        connection.execute(SET, {"value": value})


def _switch(db: Session, value: str) -> None:
    db.info[STATE] = value
    if db.in_transaction():  # otherwise the next transaction is told when it begins
        db.execute(SET, {"value": value})


def start(db: Session, user_id: int, action: str, kind: str = USER) -> str:
    """Everything this session changes from here on is one activity. It exists once something changed.
    Answers with its public id."""
    public_id = secrets.token_urlsafe(16)
    _switch(db, json.dumps({"id": public_id, "user_id": user_id, "kind": kind, "action": action}))
    return public_id


def stop(db: Session) -> None:
    """For changes that aren't worth a line in the history."""
    if db.info.get(STATE):
        db.flush()
        _switch(db, "")


@contextmanager
def paused(db: Session) -> Iterator[None]:
    """For what the app keeps in order by itself while the user does something else."""
    before = db.info.get(STATE, "")
    stop(db)
    yield
    if before:
        db.flush()
        _switch(db, before)


@contextmanager
def by_app(db: Session, user_id: int, action: str) -> Iterator[None]:
    """What a job does for one user, such as a SIP purchase that came up. Commit inside."""
    start(db, user_id, action, APP)
    try:
        yield
    finally:
        db.info[STATE] = ""

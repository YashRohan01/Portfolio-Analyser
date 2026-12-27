"""Picking a username, which becomes the first part of every address in the app.

A Bloom filter of all usernames answers most checks without the database. It can be wrong in two ways: it may take a
free name for a taken one, so a hit is looked up, and it may miss a name that another server just gave away. That is
why the unique column in the database has the last word.
"""

import re
import threading

from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.calculations.bloom_filter import BloomFilter
from app.core.errors import Conflict, InvalidRequest
from app.models import Users

VALID = re.compile(r"[a-z][a-z0-9_-]{2,29}")
SMALLEST_FILTER = 10_000

# Words that are addresses already, may become one, or would let somebody pose as the app
_WORDS = """
    account accounts activity add admin administrator analysis api app assets auth billing blog bot categories category
    confirm-email contact dashboard delete docs edit entries export families family favicon funds goals google health
    help home import index insights investments invitations invite invites kosh kosha link-google loans login logos
    logout mail me members mf mutual-funds new node_modules notifications null official openapi password payments planned
    portfolio portfolios privacy profile public recurring register reports robots root rules search security
    session settings sign-in sign-out sign-up signin signout signup sips spending src statements static stocks support
    system team terms transactions undefined user username users v1 v2 v3 v4 voice wealth webhooks www
"""
RESERVED = frozenset(_WORDS.split())


class _Known:
    """The filter, filled from the database the first time it is needed and again when it gets full."""

    def __init__(self) -> None:
        self._filter: BloomFilter | None = None
        self._lock = threading.Lock()

    def has(self, db: Session, name: str) -> bool:
        with self._lock:
            if self._filter is None or self._filter.count >= self._filter.capacity:
                names = db.scalars(select(Users.username).where(Users.username.is_not(None))).all()
                self._filter = BloomFilter(max(SMALLEST_FILTER, 2 * len(names)))
                for known in names:
                    self._filter.add(known)
            return name in self._filter

    def add(self, name: str) -> None:
        with self._lock:
            if self._filter is not None:
                self._filter.add(name)

    def forget(self) -> None:
        with self._lock:
            self._filter = None


known = _Known()


def clean(text: str) -> str:
    return text.strip().lower()


def problem_with(name: str) -> str | None:
    """Why nobody can have this name, in words for the form."""
    if len(name) < 3:
        return "Use at least 3 characters"
    if len(name) > 30:
        return "Use at most 30 characters"
    if not name[0].isascii() or not name[0].isalpha():
        return "Start with a letter from a to z"
    if not VALID.fullmatch(name):
        return "Use only letters from a to z, numbers, - and _"
    if name in RESERVED:
        return "Kosh uses this word itself. Try another one"
    return None


def is_taken(db: Session, name: str) -> bool:
    if not known.has(db, name):
        return False
    return db.scalar(select(Users.id).where(Users.username == name)) is not None


def why_not(db: Session, text: str) -> str | None:
    """What stands in the way of this name, or nothing when it is free."""
    name = clean(text)
    return problem_with(name) or ("Somebody already has this username. Try another one" if is_taken(db, name) else None)


def choose(db: Session, user: Users, text: str) -> None:
    """A username is chosen once, because links and family invites count on it."""
    name = clean(text)
    if problem := problem_with(name):
        raise InvalidRequest(problem)
    taken = Conflict("Somebody already has this username. Try another one")
    if is_taken(db, name):
        raise taken
    try:
        # In one step, so that two requests at the same moment can't both choose one
        changed = db.execute(
            update(Users).where(Users.id == user.id, Users.username.is_(None)).values(username=name)
        ).rowcount
        db.commit()
    except IntegrityError as exc:  # somebody else was faster
        db.rollback()
        known.add(name)
        raise taken from exc
    if not changed:
        raise Conflict("You already have a username")
    known.add(name)
    db.refresh(user)

"""Checks the database can be reached before the server starts: python -m app.db.check"""

import re
import sys

from sqlalchemy import create_engine, pool
from sqlalchemy.engine import make_url
from sqlalchemy.exc import OperationalError

from app.core.config import settings

TIMEOUT_SECONDS = 10
DIRECT_SUPABASE_HOST = re.compile(r"db\.\w+\.supabase\.co")
UNKNOWN_TO_POOLER = re.compile(r"tenant.*not found", re.IGNORECASE)


def connection_problem(url: str) -> str | None:
    """Why the database can't be reached, in plain words. None if it can. Never contains the password."""
    target = make_url(url)
    engine = create_engine(target, poolclass=pool.NullPool, connect_args={"connect_timeout": TIMEOUT_SECONDS})
    try:
        with engine.connect():
            return None
    except OperationalError as error:
        lines = [f"Could not connect to the database at {target.host}.", str(error.orig).strip()]
    if DIRECT_SUPABASE_HOST.fullmatch(target.host or ""):
        lines.append(
            "This is Supabase's direct address. It usually works over IPv6 only, which Docker containers rarely have. "
            "In the Supabase dashboard choose Connect > Session pooler, and use that address as DATABASE_URL in "
            "backend/.env."
        )
    elif UNKNOWN_TO_POOLER.search(lines[1]):
        lines.append(
            "This Supabase pooler does not know the project. Copy the exact address from Connect > Session pooler into "
            "DATABASE_URL in backend/.env. The number after aws- differs between projects."
        )
    else:
        lines.append("Check DATABASE_URL in backend/.env.")
    return "\n".join(lines)


def main() -> None:
    problem = connection_problem(settings.sqlalchemy_url)
    if problem:
        sys.exit(problem)


if __name__ == "__main__":
    main()

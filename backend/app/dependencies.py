"""Shared FastAPI dependencies: things endpoints ask for with Depends().

Usage in a router:
    from app.dependencies import CurrentUser, DbSession, require_admin

    @router.get("/portfolio/holdings")
    def get_holdings(user: CurrentUser, db: DbSession): ...

    @router.post("/admin/refresh-navs", dependencies=[Depends(require_admin)])
    def refresh_navs(): ...
"""

import secrets
from typing import Annotated, Literal

from fastapi import Depends, Header, HTTPException, Query, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import TokenError, decode_access_token, password_mark, verify_admin_token
from app.db.session import DATA_VERSION, REQUESTS, ask_once, get_db
from app.models import DataVersions, Users
from app.schemas.ids import AccountId
from app.services.contracts import Chosen

# The login endpoint must exist at this path and accept form data.
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/auth/login")

# One limit for all routes, because they all use this same object. "function" hands the connection back before the
# answer is sent, not after.
DbSession = Annotated[Session, Depends(get_db, scope="function", max_concurrency=REQUESTS)]

# Repeat it for several accounts: ?account_id=…&account_id=…
AccountIds = Annotated[list[AccountId] | None, Query(max_length=100)]


def get_current_user(token: Annotated[str, Depends(oauth2_scheme)], db: DbSession) -> Users:
    credentials_error = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        claims = decode_access_token(token)
        public_id, mark = claims["sub"], claims["password"]
    except (TokenError, KeyError) as exc:
        raise credentials_error from exc

    asked = (
        select(Users, DataVersions.version, DataVersions.assets_version)
        .outerjoin(DataVersions, DataVersions.user_id == Users.id)
        .where(Users.public_id == public_id)
    )
    found = ask_once(db, lambda db: db.execute(asked).first())
    if found is None:
        raise credentials_error
    user, version, assets_version = found
    if not secrets.compare_digest(mark, password_mark(user.password_hash)):
        raise credentials_error  # the password was changed since
    db.info[DATA_VERSION] = (version or 0, assets_version or 0)
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is disabled")
    return user


CurrentUser = Annotated[Users, Depends(get_current_user)]


def _choice(
    kind: Annotated[list[str] | None, Query(max_length=100)] = None,
    place: Annotated[list[str] | None, Query(max_length=100)] = None,
    state: Literal["open", "closed"] | None = None,
) -> Chosen:
    return Chosen(tuple(kind or ()), tuple(place or ()), state)


# Repeat it for several: ?kind=BANK_FD&kind=PPF
Choice = Annotated[Chosen, Depends(_choice)]


def require_admin(x_admin_token: Annotated[str | None, Header()] = None) -> None:
    """Guards endpoints that scheduled jobs call. Reads the X-Admin-Token header."""
    if not verify_admin_token(x_admin_token):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid admin token")

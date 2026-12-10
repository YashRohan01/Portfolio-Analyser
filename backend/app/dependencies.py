"""Shared FastAPI dependencies: things endpoints ask for with Depends().

Usage in a router:
    from app.dependencies import CurrentUser, DbSession, require_admin

    @router.get("/portfolio/holdings")
    def get_holdings(user: CurrentUser, db: DbSession): ...

    @router.post("/admin/refresh-navs", dependencies=[Depends(require_admin)])
    def refresh_navs(): ...
"""

from typing import Annotated

from fastapi import Depends, Header, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.orm import Session

from app.core.security import TokenError, decode_access_token, verify_admin_token
from app.database import get_db
from app.models.users import Users

# The login endpoint must exist at this path and accept form data.
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/auth/login")


# ---------- Database session ----------

DbSession = Annotated[Session, Depends(get_db)]


# ---------- Logged-in user ----------

def get_current_user(
    token: Annotated[str, Depends(oauth2_scheme)],
    db: DbSession,
) -> Users:
    credentials_error = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = decode_access_token(token)
        user_id = int(payload["sub"])
    except (TokenError, KeyError, ValueError):
        raise credentials_error

    user = db.get(Users, user_id)
    if user is None:
        raise credentials_error
    if not Users.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is disabled")
    return user


CurrentUser = Annotated[Users, Depends(get_current_user)]


# ---------- Admin-only endpoints (called by GitHub Actions) ----------

def require_admin(
    x_admin_token: Annotated[str | None, Header()] = None,   # reads the "X-Admin-Token" header
) -> None:
    if not verify_admin_token(x_admin_token):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid admin token")
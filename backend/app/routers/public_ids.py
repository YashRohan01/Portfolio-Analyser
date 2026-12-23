"""The kind of route every router with a user's own rows is made of.

    router = APIRouter(prefix="/accounts", route_class=PublicIdRoute)

Endpoints and services then work with the numbers of rows, and the outside only sees public ids. An endpoint that
takes or answers with ids has parameters called `user` and `db`.
"""

import functools
from collections.abc import Callable
from typing import Any

from fastapi.routing import APIRoute

from app.services import public_id_service


def _with_public_ids(endpoint: Callable) -> Callable:
    if hasattr(endpoint, "hides_numbers"):  # FastAPI makes the route again when the router is added to the app
        return endpoint

    @functools.wraps(endpoint)
    def run(**given: Any) -> Any:
        user, db = given.get("user"), given.get("db")
        if user is not None and db is not None:
            asked = {name: value for name, value in given.items() if name not in ("user", "db")}
            given |= public_id_service.to_numbers(db, user.id, asked)
        answer = endpoint(**given)
        if db is not None:
            public_id_service.fill_public(db, answer)
        return answer

    run.hides_numbers = True
    return run


class PublicIdRoute(APIRoute):
    def __init__(self, path: str, endpoint: Callable, **options: Any):
        super().__init__(path, _with_public_ids(endpoint), **options)

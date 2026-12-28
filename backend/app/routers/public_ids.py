"""The kind of route every router with a user's own rows is made of.

    router = APIRouter(prefix="/accounts", route_class=PublicIdRoute)

Endpoints and services then work with the numbers of rows, and the outside only sees public ids. An endpoint that
takes or answers with ids has parameters called `user` and `db`.

What they change is recorded in the user's activity history, unless the endpoint is a GET.

The answer of a GET is kept until something of the user changes (see kept_answers.py). An endpoint whose answer depends
on more than the user's own rows and the prices says so with `@always_fresh`, or its whole router with `FreshRoute`.
"""

import functools
import gzip
from collections.abc import Callable, Coroutine
from typing import Any

from fastapi import Request, Response
from fastapi.routing import APIRoute
from pydantic import TypeAdapter

from app.core import watching
from app.core.asking import Asking, asking
from app.core.errors import Conflict
from app.db.session import DATA_VERSION
from app.services import activity_recorder, kept_answers, kept_reads, public_id_service
from app.utils.dates import today

GZIP_LEVEL = 1  # most of the gain, in a fraction of a millisecond


def always_fresh(endpoint: Callable) -> Callable:
    """Never keep its answer. Goes below the line with the route."""
    endpoint.is_always_fresh = True
    return endpoint


def _send(packed: bytes, how: str) -> Response:
    headers = {"Vary": "Accept-Encoding", "X-Cache": how}
    if asking.get().takes_gzip:
        headers["Content-Encoding"] = "gzip"
    else:
        packed = gzip.decompress(packed)
    return Response(packed, media_type="application/json", headers=headers)


def _kept_answer(answer: Callable[[], Any], model: TypeAdapter, user_id: int, db: Any) -> Response:
    version, assets_version = db.info[DATA_VERSION]
    request = asking.get()
    key = kept_answers.key_of(user_id, str(version), today(), request.path)
    assets_key = kept_answers.key_of(user_id, f"assets{assets_version}", today(), request.path)
    packed, prices = kept_answers.find(key, assets_key)
    watching.ANSWERS.labels("no" if packed is None else "yes").inc()
    if packed is not None:
        return _send(packed, "HIT")
    kept_reads.begin(db, user_id, version, assets_version, prices)
    value = model.validate_python(answer(), from_attributes=True)
    packed = gzip.compress(model.dump_json(value, by_alias=True), GZIP_LEVEL)
    if request.is_complete:
        kept_answers.keep(key if request.uses_spending else assets_key, packed, prices)
    return _send(packed, "MISS")


def _with_public_ids(
    endpoint: Callable, changes_things: bool, model: TypeAdapter | None, only_shares: bool = False
) -> Callable:
    if hasattr(endpoint, "hides_numbers"):  # FastAPI makes the route again when the router is added to the app
        return endpoint
    action = f"{endpoint.__module__.rpartition('.')[2]}.{endpoint.__name__}"

    def work(given: dict[str, Any]) -> Any:
        user, db = given.get("user"), given.get("db")
        if user is not None and db is not None:
            asked = {name: value for name, value in given.items() if name not in ("user", "db")}
            given |= public_id_service.to_numbers(db, user.id, asked)
            if changes_things:
                activity_recorder.start(db, user.id, action)
        try:
            answer = endpoint(**given)
        except Conflict as exc:
            if db is not None:
                exc.in_the_way = public_id_service.still_there(db, exc.in_the_way)
            raise
        if db is not None:
            public_id_service.fill_public(db, answer)
        return answer

    @functools.wraps(endpoint)
    def run(**given: Any) -> Any:
        user, db = given.get("user"), given.get("db")
        if user is None or db is None or asking.get() is None:
            return work(given)
        if only_shares:
            kept_reads.begin(db, user.id, *db.info[DATA_VERSION], kept_answers.find()[1])
        if model is None:
            return work(given)
        return _kept_answer(lambda: work(given), model, user.id, db)

    run.hides_numbers = True
    return run


class PublicIdRoute(APIRoute):
    keeps_answers = True

    def __init__(self, path: str, endpoint: Callable, **options: Any):
        only_reads = set(options.get("methods") or ()) == {"GET"}
        shape = options.get("response_model")
        can_keep = (
            only_reads
            and self.keeps_answers
            and not hasattr(endpoint, "is_always_fresh")
            and isinstance(shape, type | type(list[int]))
        )
        super().__init__(
            path,
            _with_public_ids(
                endpoint,
                not only_reads,
                TypeAdapter(shape) if can_keep else None,
                only_shares=only_reads and not self.keeps_answers,
            ),
            **options,
        )

    def get_route_handler(self) -> Callable[[Request], Coroutine[Any, Any, Response]]:
        handle = super().get_route_handler()

        async def run(request: Request) -> Response:
            takes_gzip = "gzip" in request.headers.get("Accept-Encoding", "")
            asking.set(Asking(f"{request.url.path}?{request.url.query}", takes_gzip))
            return await handle(request)

        return run


class FreshRoute(PublicIdRoute):
    """For what also depends on other people, such as a family. What it reads of the user's own is still shared."""

    keeps_answers = False

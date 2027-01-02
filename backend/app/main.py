import logging
import threading
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from anyio.to_thread import current_default_thread_limiter
from fastapi import Depends, FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.exc import DataError, OperationalError
from sqlalchemy.exc import TimeoutError as NoConnection

from app.core import shared, watching
from app.core.config import NEW_SECRET, settings
from app.core.errors import AppError
from app.core.protection import Protection
from app.core.scheduler import Scheduler
from app.db.session import THREADS, engine, open_ahead
from app.dependencies import require_admin
from app.routers import (
    accounts,
    activity,
    admin,
    auth,
    categories,
    chat,
    entries,
    families,
    goals,
    investments,
    loans,
    logos,
    mutual_funds,
    portfolio,
    recurring,
    sips,
    statements,
    stocks,
    trades,
    transactions,
    users,
    voice,
    wealth,
    widgets,
)
from app.services import daily_service

watching.set_up_logs()
log = logging.getLogger(__name__)

DEADLOCK = "40P01"


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    logos.check_client_id()
    if settings.weak_secrets:
        log.warning("Too easy to guess: %s. %s", ", ".join(settings.weak_secrets), NEW_SECRET)
    # Everything asks the database, so more threads than connections would only wait in each other's way. A few more are
    # for what waits for somebody else, such as a voice model.
    current_default_thread_limiter().total_tokens = THREADS
    scheduler = Scheduler(daily_service.run, settings.SCHEDULER_HOURS * 3600)
    threading.Thread(target=open_ahead, name="open-ahead", daemon=True).start()
    if settings.ENABLE_SCHEDULER:
        scheduler.start()
    yield
    scheduler.stop()


# The description of the API is for developers, so it isn't there once deployed
IS_DEV = settings.ENVIRONMENT == "dev"
app = FastAPI(
    title="Kosh",
    lifespan=lifespan,
    docs_url="/docs" if IS_DEV else None,
    redoc_url=None,
    openapi_url="/openapi.json" if IS_DEV else None,
)

# Added before CORS, which wraps it, so the browser can also read a refusal
app.add_middleware(Protection)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[*settings.CORS_ORIGINS, "https://localhost"],  # the last one is the Android app
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Retry-After", "X-Request-ID"],
)


@app.exception_handler(AppError)
def handle_app_error(_: Request, error: AppError) -> JSONResponse:
    wait = getattr(error, "retry_after", None)
    headers = {"Retry-After": str(wait)} if wait else None
    content: dict[str, Any] = {"detail": error.message}
    if in_the_way := getattr(error, "in_the_way", None):
        content["in_the_way"] = in_the_way.model_dump(mode="json")
    return JSONResponse(status_code=error.status_code, content=content, headers=headers)


@app.exception_handler(RequestValidationError)
def handle_wrong_input(_: Request, error: RequestValidationError) -> JSONResponse:
    """What is wrong and where, without repeating what was sent: it can be a password."""
    issues = [{"type": item["type"], "loc": item["loc"], "msg": item["msg"]} for item in error.errors()]
    return JSONResponse({"detail": issues}, status_code=422)


@app.exception_handler(DataError)
def handle_impossible_value(_: Request, error: DataError) -> JSONResponse:
    """Such as a number that is too large for its column."""
    log.info("The database refused a value: %s", type(error.orig).__name__)
    return JSONResponse({"detail": "One of these values can't be right. Check them and try again."}, status_code=422)


@app.exception_handler(ValueError)
def handle_zero_character(_: Request, error: ValueError) -> JSONResponse:
    """Postgres can't store the character with the number 0. Nobody can type it, so only programs send it."""
    if "NUL (0x00)" not in str(error):
        raise error  # a mistake of ours
    return JSONResponse({"detail": "This text has a character that can't be saved."}, status_code=422)


@app.exception_handler(OperationalError)
def handle_lost_database(_: Request, error: OperationalError) -> JSONResponse:
    """The database can't be reached, for example while the internet connection is down. It often passes quickly."""
    if getattr(error.orig, "pgcode", None) and not error.connection_invalidated:
        if error.orig.pgcode != DEADLOCK:
            raise error  # the database answered, so this is something else
        log.warning("Two changes waited for each other, and the database stopped one")
        message = "Something else of yours was being saved at the same moment. Try again."
        return JSONResponse({"detail": message}, status_code=503, headers={"Retry-After": "1"})
    log.error("The database can't be reached: %s", str(error.orig).strip())
    message = "Kosh can't reach its database right now. This often passes within a minute. Try again in a moment."
    return JSONResponse({"detail": message}, status_code=503, headers={"Retry-After": "5"})


@app.exception_handler(NoConnection)
def handle_full_house(_: Request, error: NoConnection) -> JSONResponse:
    """Every connection to the database was in use for a while. Saying so at once keeps the rest going."""
    log.error("No connection to the database became free: %s", error)
    message = "Kosh is very busy right now. Try again in a moment."
    return JSONResponse({"detail": message}, status_code=503, headers={"Retry-After": "5"})


@app.get("/health", tags=["Health"])
async def health() -> dict[str, str]:
    """The process is alive. Says nothing about the database, because a restart wouldn't bring that back."""
    return {"status": "ok"}


@app.get("/ready", tags=["Health"])
def ready() -> JSONResponse:
    """Whether this server can take requests: a load balancer sends them elsewhere until it can."""
    try:
        with engine.connect() as connection:
            connection.execute(select(1))
        database = "ok"
    except (OperationalError, NoConnection):
        database = "unreachable"
    redis = "not used"
    if shared.is_used():  # Kosh works without it, so it is only told
        redis = "ok" if shared.ask(lambda client: client.ping())[0] else "unreachable"
    is_ready = database == "ok"
    return JSONResponse({"database": database, "redis": redis}, status_code=200 if is_ready else 503)


@app.get("/metrics", tags=["Health"], dependencies=[Depends(require_admin)])
def metrics() -> Response:
    """Counts and times for Prometheus. Needs the admin token."""
    return Response(watching.numbers(), media_type="text/plain; version=0.0.4")


for module in (
    auth,
    users,
    mutual_funds,
    trades,
    transactions,
    recurring,
    sips,
    stocks,
    investments,
    portfolio,
    families,
    goals,
    logos,
    accounts,
    activity,
    entries,
    statements,
    categories,
    chat,
    voice,
    loans,
    wealth,
    widgets,
    admin,
):
    app.include_router(module.router)

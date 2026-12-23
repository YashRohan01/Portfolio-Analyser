import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import DataError

from app.core.config import settings
from app.core.errors import AppError
from app.core.protection import protect
from app.core.scheduler import Scheduler
from app.routers import (
    accounts,
    activity,
    admin,
    auth,
    categories,
    entries,
    families,
    investments,
    loans,
    logos,
    mutual_funds,
    portfolio,
    recurring,
    sips,
    statements,
    stocks,
    transactions,
    users,
    voice,
    wealth,
)
from app.services import daily_service

logging.basicConfig(level=logging.INFO)
log = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    scheduler = Scheduler(daily_service.run, settings.SCHEDULER_HOURS * 3600)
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
app.middleware("http")(protect)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Retry-After"],
)


@app.exception_handler(AppError)
def handle_app_error(_: Request, error: AppError) -> JSONResponse:
    wait = getattr(error, "retry_after", None)
    headers = {"Retry-After": str(wait)} if wait else None
    return JSONResponse(status_code=error.status_code, content={"detail": error.message}, headers=headers)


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


@app.get("/health", tags=["Health"])
def health() -> dict[str, str]:
    return {"status": "ok"}


for module in (
    auth,
    users,
    mutual_funds,
    transactions,
    recurring,
    sips,
    stocks,
    investments,
    portfolio,
    families,
    logos,
    accounts,
    activity,
    entries,
    statements,
    categories,
    voice,
    loans,
    wealth,
    admin,
):
    app.include_router(module.router)

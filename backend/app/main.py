import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.core.config import settings
from app.core.errors import AppError
from app.core.scheduler import Scheduler
from app.routers import admin, auth, investments, logos, mutual_funds, portfolio, sips, stocks, transactions, users
from app.services import daily_service

logging.basicConfig(level=logging.INFO)


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    scheduler = Scheduler(daily_service.run, settings.SCHEDULER_HOURS * 3600)
    if settings.ENABLE_SCHEDULER:
        scheduler.start()
    yield
    scheduler.stop()


app = FastAPI(title="Portfolio Analyser", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(AppError)
def handle_app_error(_: Request, error: AppError) -> JSONResponse:
    return JSONResponse(status_code=error.status_code, content={"detail": error.message})


@app.get("/health", tags=["Health"])
def health() -> dict[str, str]:
    return {"status": "ok"}


for module in (auth, users, mutual_funds, transactions, sips, stocks, investments, portfolio, logos, admin):
    app.include_router(module.router)

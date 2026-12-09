from fastapi import FastAPI
from backend.app.routers import mutual_funds

app = FastAPI()

app.include_router(mutual_funds.router)
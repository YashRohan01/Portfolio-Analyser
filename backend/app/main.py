from fastapi import FastAPI
from routers import mutual_funds, users, auth

app = FastAPI()

app.include_router(auth.router)
app.include_router(mutual_funds.router)
app.include_router(users.router)

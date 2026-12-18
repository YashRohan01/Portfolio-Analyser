from dependencies import CurrentUser, DbSession
from fastapi import APIRouter, HTTPException
from schemas.transactions import AddTransaction

router = APIRouter(prefix='/transactions', tags=["Transactions"])

@router.post("/add_transaction")
async def add_transaction(transaction_info: AddTransaction, user: CurrentUser):
    scheme_code = transaction_info.scheme_code
    schema_model = 
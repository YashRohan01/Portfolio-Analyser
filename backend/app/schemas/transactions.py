from pydantic import BaseModel

class AddTransaction(BaseModel):
    scheme_code: int
    txn_type: str
    txn_date: str
    amount: float
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Query, Response

from app.dependencies import AccountIds, CurrentUser, DbSession
from app.routers.public_ids import PublicIdRoute
from app.schemas.accounts import (
    AccountIn,
    AccountOut,
    BalanceIn,
    BalancePoint,
    BalanceTrend,
    PlannedPage,
    StatementPage,
)
from app.schemas.ids import AccountId
from app.schemas.pages import Paging
from app.services import account_service, balance_service, planned_service, statement_service

router = APIRouter(prefix="/accounts", tags=["Accounts"], route_class=PublicIdRoute)


@router.get("", response_model=list[AccountOut])
def list_accounts(user: CurrentUser, db: DbSession):
    """Every account with its balance, closed ones too."""
    return balance_service.accounts(db, user.id)


@router.post("", response_model=AccountOut, status_code=201)
def add_account(details: AccountIn, user: CurrentUser, db: DbSession):
    return balance_service.account(db, user.id, account_service.add(db, user.id, details))


# These two come before the page of one account, whose address would match them too


@router.get("/trend", response_model=BalanceTrend)
def get_trend(
    user: CurrentUser,
    db: DbSession,
    account_id: AccountIds = None,
    since: date | None = None,
    until: date | None = None,
):
    """The balance of several accounts together over time, and how much it changed."""
    return balance_service.trend(db, user.id, account_id, since, until)


@router.get("/planned", response_model=PlannedPage)
def get_planned(user: CurrentUser, db: DbSession, paging: Paging, account_id: AccountIds = None):
    """The next SIP, instalment, EMI and card bill of each kind that these accounts pay."""
    return planned_service.list_page(db, user.id, account_id, paging)


@router.get("/{account_id}", response_model=AccountOut)
def get_account(account_id: AccountId, user: CurrentUser, db: DbSession):
    return balance_service.account(db, user.id, account_id)


@router.put("/{account_id}", response_model=AccountOut)
def change_account(account_id: AccountId, details: AccountIn, user: CurrentUser, db: DbSession):
    account_service.change(db, user.id, account_id, details)
    return balance_service.account(db, user.id, account_id)


@router.delete("/{account_id}", status_code=204)
def delete_account(account_id: AccountId, user: CurrentUser, db: DbSession):
    """Only an account without any transactions. Others are closed."""
    account_service.delete(db, user.id, account_id)


@router.get("/{account_id}/statement", response_model=StatementPage)
def get_statement(
    account_id: AccountId,
    user: CurrentUser,
    db: DbSession,
    limit: Annotated[int, Query(ge=1, le=100)] = 30,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    """Everything that went in and out, with the balance after each."""
    return balance_service.statement(db, user.id, account_id, limit, offset)


@router.get("/{account_id}/statement/file", response_class=Response)
def download_statement(
    account_id: AccountId, user: CurrentUser, db: DbSession, since: date | None = None, until: date | None = None
):
    """The same as a CSV file, oldest first. Without dates it is everything."""
    text = statement_service.export(db, user.id, account_id, since, until)
    # The mark at the start tells Excel that the rupee sign and Indian names are UTF-8
    return Response("\ufeff" + text, media_type="text/csv; charset=utf-8")


@router.get("/{account_id}/history", response_model=list[BalancePoint])
def get_history(
    account_id: AccountId, user: CurrentUser, db: DbSession, since: date | None = None, until: date | None = None
):
    """The balance over time, for the graph."""
    return balance_service.history(db, user.id, account_id, since, until)


@router.post("/{account_id}/correction", response_model=AccountOut)
def correct_balance(account_id: AccountId, details: BalanceIn, user: CurrentUser, db: DbSession):
    """Say what the bank shows. The difference is added as a visible correction."""
    balance_service.correct(db, user.id, account_id, details.balance)
    return balance_service.account(db, user.id, account_id)


@router.put("/{account_id}/closing", status_code=204)
def close_account(account_id: AccountId, user: CurrentUser, db: DbSession):
    balance_service.close(db, user.id, account_id)


@router.delete("/{account_id}/closing", status_code=204)
def reopen_account(account_id: AccountId, user: CurrentUser, db: DbSession):
    account_service.reopen(db, user.id, account_id)

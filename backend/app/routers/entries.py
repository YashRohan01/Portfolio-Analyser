from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Query

from app.dependencies import AccountIds, CurrentUser, DbSession
from app.routers.public_ids import PublicIdRoute
from app.schemas.entries import (
    EntriesIn,
    EntryDraft,
    EntryIn,
    EntryOut,
    EntryPage,
    NoteOut,
    PayeeOut,
    SpendingOut,
    Warning,
)
from app.schemas.ids import CategoryId, EntryId
from app.schemas.narrowing import Narrowed
from app.services import entry_check_service, entry_service, note_service, spending_service
from app.services.rate_limiter import entry_throttle

router = APIRouter(prefix="/entries", tags=["Expenses, income and transfers"], route_class=PublicIdRoute)


@router.get("", response_model=EntryPage)
def list_entries(
    user: CurrentUser,
    db: DbSession,
    asked: Narrowed,
    kind: Literal["EXPENSE", "INCOME", "TRANSFER", "CORRECTION"] | None = None,
    category_id: Annotated[list[CategoryId] | None, Query(max_length=100)] = None,
    uncategorised: bool = False,
    limit: Annotated[int, Query(ge=1, le=100)] = 30,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    return entry_service.list_page(
        db,
        user.id,
        asked,
        kind=kind,
        category_ids=category_id,
        uncategorised=uncategorised,
        limit=limit,
        offset=offset,
    )


@router.post("", response_model=EntryOut, status_code=201)
def add_entry(details: EntryIn, user: CurrentUser, db: DbSession):
    """One new transaction per user every 5 seconds, typed or spoken."""
    with entry_throttle.turn(user.id):
        return entry_service.add(db, user.id, details)


@router.post("/several", status_code=204)
def add_entries(details: EntriesIn, user: CurrentUser, db: DbSession):
    """What was told in one message, each as a transaction of its own. Counts as one turn."""
    with entry_throttle.turn(user.id):
        entry_service.add_several(db, user.id, details.entries)


@router.post("/check", response_model=list[Warning])
def check_entry(details: EntryDraft, user: CurrentUser, db: DbSession, entry_id: EntryId | None = None):
    """What to point out before saving, such as a balance that is too low. Saves nothing."""
    return entry_check_service.check(db, user.id, details, entry_id)


@router.get("/payees", response_model=list[PayeeOut])
def list_payees(user: CurrentUser, db: DbSession, q: Annotated[str, Query(max_length=100)] = ""):
    return entry_service.payees(db, user.id, q)


@router.get("/notes", response_model=list[NoteOut])
def list_notes(user: CurrentUser, db: DbSession, q: Annotated[str, Query(max_length=200)] = ""):
    """Notes the user wrote before that fit what is being typed."""
    return note_service.past(db, user.id, q)


@router.get("/spending", response_model=SpendingOut)
def get_spending(
    user: CurrentUser,
    db: DbSession,
    since: date | None = None,
    until: date | None = None,
    account_id: AccountIds = None,
):
    """Spending by category, payee and account. Without dates it is this month so far."""
    return spending_service.report(db, user.id, since, until, account_id)


@router.put("/{entry_id}", response_model=EntryOut)
def change_entry(entry_id: EntryId, details: EntryIn, user: CurrentUser, db: DbSession):
    return entry_service.change(db, user.id, entry_id, details)


@router.delete("/{entry_id}", status_code=204)
def delete_entry(entry_id: EntryId, user: CurrentUser, db: DbSession):
    entry_service.delete(db, user.id, entry_id)

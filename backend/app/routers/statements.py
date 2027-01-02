from typing import Annotated

from fastapi import APIRouter, File, Form, Query, UploadFile

from app.dependencies import CurrentUser, DbSession
from app.routers.public_ids import PublicIdRoute
from app.schemas.ids import AccountId, StatementId
from app.schemas.pages import Page, Paging
from app.schemas.statements import (
    DuplicateOut,
    DuplicatesIn,
    LineChoice,
    Part,
    PrintedLineOut,
    StatementGroup,
    StatementLineOut,
    StatementLook,
    StatementOut,
    StatementSaveIn,
)
from app.services import statement_matcher, statement_reader, statement_service
from app.services.rate_limiter import statement_limiter

router = APIRouter(prefix="/statements", tags=["Bank and card statements"], route_class=PublicIdRoute)

Key = Annotated[str, Query(max_length=200)]


GivenFile = Annotated[UploadFile, File(description="PDF, Excel or CSV, up to 15 MB")]
Password = Annotated[str | None, Form(max_length=200, description="Only when the file has one. Never kept.")]


def _content(file: UploadFile) -> bytes:
    return file.file.read(statement_reader.LARGEST + 1)  # one more, so that too large is noticed


@router.post("/look", response_model=StatementLook)
def look_at_statement(user: CurrentUser, db: DbSession, file: GivenFile, password: Password = None):
    """Finds the account a statement is for. Answers 423 when the file is locked. Keeps nothing."""
    statement_limiter.take(user.public_id)
    return statement_matcher.look(db, user.id, file.filename or "", _content(file), password)


@router.post("", response_model=StatementOut, status_code=201)
def read_statement(
    user: CurrentUser,
    db: DbSession,
    account_id: Annotated[AccountId, Form()],
    file: GivenFile,
    password: Password = None,
):
    """Reads a statement for review. Answers 423 when the file is locked. Adds no transaction yet."""
    statement_limiter.take(user.public_id)
    return statement_service.add(db, user.id, account_id, file.filename or "", _content(file), password)


@router.get("", response_model=Page[StatementOut])
def list_statements(user: CurrentUser, db: DbSession, paging: Paging, account_id: AccountId | None = None):
    return statement_service.list_page(db, user.id, account_id, paging)


@router.get("/{statement_id}", response_model=StatementOut)
def get_statement(statement_id: StatementId, user: CurrentUser, db: DbSession):
    return statement_service.get(db, user.id, statement_id)


@router.get("/{statement_id}/groups", response_model=Page[StatementGroup])
def list_groups(statement_id: StatementId, part: Part, user: CurrentUser, db: DbSession, paging: Paging):
    """The lines by payee: those to ask about, those sorted, and those the app has already."""
    return statement_service.groups(db, user.id, statement_id, part, paging)


@router.get("/{statement_id}/all", response_model=Page[PrintedLineOut])
def list_everything(statement_id: StatementId, user: CurrentUser, db: DbSession, paging: Paging):
    """Every line, the earliest first, to compare with the statement itself."""
    return statement_service.as_printed(db, user.id, statement_id, paging)


@router.get("/{statement_id}/lines", response_model=Page[StatementLineOut])
def list_lines(
    statement_id: StatementId, part: Part, is_in: bool, user: CurrentUser, db: DbSession, paging: Paging, key: Key = ""
):
    return statement_service.lines_of(db, user.id, statement_id, part, key, is_in, paging)


@router.patch("/{statement_id}/lines")
def choose_for_lines(statement_id: StatementId, choice: LineChoice, user: CurrentUser, db: DbSession) -> dict[str, int]:
    return {"changed": statement_service.choose(db, user.id, statement_id, choice)}


@router.get("/{statement_id}/duplicates", response_model=Page[DuplicateOut])
def list_duplicates(statement_id: StatementId, user: CurrentUser, db: DbSession, paging: Paging):
    """Lines with the date and amount of a transaction the account has already."""
    return statement_service.duplicates(db, user.id, statement_id, paging)


@router.patch("/{statement_id}/duplicates")
def choose_for_duplicates(
    statement_id: StatementId, details: DuplicatesIn, user: CurrentUser, db: DbSession
) -> dict[str, int]:
    return {"left_out": statement_service.choose_duplicates(db, user.id, statement_id, details)}


@router.post("/{statement_id}/save", response_model=StatementOut)
def save_statement(statement_id: StatementId, details: StatementSaveIn, user: CurrentUser, db: DbSession):
    """Adds its lines as transactions. The five seconds between two typed transactions don't apply here."""
    return statement_service.save(db, user.id, statement_id, details.start_here)


@router.delete("/{statement_id}", status_code=204)
def delete_statement(statement_id: StatementId, user: CurrentUser, db: DbSession):
    """Throws away a review, or undoes a saved statement."""
    statement_service.remove(db, user.id, statement_id)

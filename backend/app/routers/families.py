"""The user's family. Every endpoint works on the family the user is in, so no address names a family."""

from fastapi import APIRouter

from app.dependencies import CurrentUser, DbSession
from app.schemas.families import (
    FamilyIn,
    FamilyState,
    InviteOut,
    InviteView,
    PersonIn,
    PersonOut,
    TokenIn,
)
from app.services import family_invite_service, family_service

router = APIRouter(prefix="/family", tags=["Family"])


@router.get("", response_model=FamilyState)
def get_family(user: CurrentUser, db: DbSession):
    """Who is in the family, and the invites that have no answer yet."""
    return family_invite_service.state(db, user)


@router.post("", response_model=FamilyState, status_code=201)
def start_family(details: FamilyIn, user: CurrentUser, db: DbSession):
    family_service.start(db, user, details.name)
    return family_invite_service.state(db, user)


@router.patch("", response_model=FamilyState)
def rename_family(details: FamilyIn, user: CurrentUser, db: DbSession):
    family_service.rename(db, user, details.name)
    return family_invite_service.state(db, user)


@router.delete("/members/{member_id}", status_code=204)
def remove_member(member_id: str, user: CurrentUser, db: DbSession):
    """Your own id to leave, or somebody else's if you run the family."""
    family_service.remove(db, user, member_id)


# ---------- Invites ----------


@router.post("/people/search", response_model=PersonOut)
def find_person(details: PersonIn, user: CurrentUser, db: DbSession):
    """A POST, so that no email address ends up in an address or a log."""
    return family_invite_service.look_up(db, user, details.who)


@router.post("/invites", response_model=InviteOut, status_code=201)
def invite_person(details: PersonIn, user: CurrentUser, db: DbSession):
    return family_invite_service.invite(db, user, details.who)


@router.post("/invites/view", response_model=InviteView)
def view_invite(details: TokenIn, user: CurrentUser, db: DbSession):
    """What the link in the email leads to."""
    return family_invite_service.view(db, user, details.token)


@router.post("/invites/accept", status_code=204)
def accept_invite(details: TokenIn, user: CurrentUser, db: DbSession):
    family_invite_service.accept(db, user, details.token)


@router.post("/invites/decline", status_code=204)
def decline_invite(details: TokenIn, user: CurrentUser, db: DbSession):
    family_invite_service.decline(db, user, details.token)


@router.post("/invites/{invite_id}/send", response_model=InviteOut)
def send_invite_again(invite_id: str, user: CurrentUser, db: DbSession):
    return family_invite_service.send_again(db, user, invite_id)


@router.delete("/invites/{invite_id}", status_code=204)
def cancel_invite(invite_id: str, user: CurrentUser, db: DbSession):
    family_invite_service.cancel(db, user, invite_id)

"""The user's family. Every endpoint works on the family the user is in, so no address names a family."""

from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Query

from app.dependencies import CurrentUser, DbSession
from app.routers.public_ids import FreshRoute
from app.schemas.families import (
    FamilyHoldingPage,
    FamilyIn,
    FamilyState,
    FamilySummary,
    InviteOut,
    InviteView,
    Level,
    PersonIn,
    PersonOut,
    PrivacyIn,
    PrivacyPage,
    PrivateTransactionPage,
    TokenIn,
)
from app.schemas.pages import Paging
from app.schemas.portfolio import AllocationOut, TimelineOut
from app.services import family_invite_service, family_portfolio_service, family_privacy_service, family_service

router = APIRouter(prefix="/family", tags=["Family"], route_class=FreshRoute)

# Repeat it for several people: ?member=…&member=…
Members = Annotated[list[str] | None, Query(alias="member", max_length=family_service.MOST_PEOPLE)]
OneMember = Annotated[str | None, Query(max_length=40)]
# MUTUAL_FUND, STOCK, or a type of other asset such as PPF
KindOfAsset = Annotated[str | None, Query(max_length=40)]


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


# ---------- What the user keeps from the family. It can be chosen before joining one ----------


@router.get("/privacy", response_model=PrivacyPage)
def list_own_privacy(
    user: CurrentUser,
    db: DbSession,
    paging: Paging,
    q: Annotated[str, Query(max_length=100)] = "",
    level: Level | None = None,
    kind: KindOfAsset = None,
    member: OneMember = None,
):
    """The user's own investments, and what the family sees of each, or one member of it."""
    return family_privacy_service.holdings(db, user.id, paging, q, level, kind, member)


@router.get("/privacy/transactions", response_model=PrivateTransactionPage)
def list_own_transaction_privacy(
    user: CurrentUser,
    db: DbSession,
    paging: Paging,
    asset_type: Annotated[str, Query(max_length=20)],
    ref: Annotated[str, Query(max_length=40)],
    member: OneMember = None,
):
    return family_privacy_service.transactions(db, user.id, asset_type, ref, paging, member)


@router.put("/privacy", status_code=204)
def choose_privacy(details: PrivacyIn, user: CurrentUser, db: DbSession):
    """Show, hide or leave out investments and transactions, for everybody or for one member."""
    family_privacy_service.choose(db, user.id, details)


# ---------- The holdings of everybody together ----------


@router.get("/summary", response_model=FamilySummary)
def get_family_summary(user: CurrentUser, db: DbSession, members: Members = None):
    return family_portfolio_service.summary(db, user, members)


@router.get("/holdings", response_model=FamilyHoldingPage)
def list_family_holdings(
    user: CurrentUser,
    db: DbSession,
    paging: Paging,
    members: Members = None,
    asset_type: str | None = None,
    q: Annotated[str, Query(max_length=100)] = "",
    category: str | None = None,
    sort: Literal["name", "invested", "value", "total_gain", "yearly_return", "share"] = "value",
    ascending: bool = False,
):
    return family_portfolio_service.holdings(db, user, paging, members, asset_type, q, category, sort, ascending)


@router.get("/allocation", response_model=AllocationOut)
def get_family_allocation(user: CurrentUser, db: DbSession, members: Members = None):
    return family_portfolio_service.allocation(db, user, members)


@router.get("/timeline", response_model=TimelineOut)
def get_family_timeline(
    user: CurrentUser,
    db: DbSession,
    members: Members = None,
    benchmark: Annotated[list[str] | None, Query()] = None,
    since: date | None = None,
    until: date | None = None,
):
    return family_portfolio_service.timeline(db, user, members, benchmark, since, until)

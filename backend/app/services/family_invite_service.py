"""Inviting somebody to a family, and their answer.

Emails aren't verified at sign-up, so an account alone doesn't prove whose it is. That is why an invite can only be
accepted with the link in its email, by the account it was sent to.
"""

import hashlib
import logging
import secrets
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import Conflict, InvalidRequest, NotAllowed, NotFound, SourceUnavailable
from app.models import Families, FamilyInvites, FamilyMembers, Users
from app.schemas.families import FamilyOut, FamilyState, InviteOut, InviteView, MemberOut, PersonOut
from app.services import email_service, family_service, user_service
from app.services.family_service import MEMBER, MOST_PEOPLE, OWNER, name_of
from app.services.rate_limiter import inbox_limiter, invite_limiter, invite_link_limiter, member_search_limiter
from app.utils.dates import INDIA

log = logging.getLogger(__name__)

DAYS = 7
PENDING, ACCEPTED, DECLINED, CANCELLED = "PENDING", "ACCEPTED", "DECLINED", "CANCELLED"
NOBODY = "Nobody on Kosha has this username or email. Check the spelling, or ask them to create an account first."
NO_INVITE = "This invite no longer works. Ask for a new one."


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _is_expired(invite: FamilyInvites) -> bool:
    return invite.expires_at <= _now()


# ---------- What a user sees of their family ----------


def state(db: Session, user: Users) -> FamilyState:
    waiting = db.scalar(
        select(func.count())
        .select_from(FamilyInvites)
        .where(
            FamilyInvites.invited_user_id == user.id,
            FamilyInvites.status == PENDING,
            FamilyInvites.expires_at > _now(),
        )
    )
    mine = family_service.membership(db, user.id)
    return FamilyState(
        family=_family(db, mine) if mine else None, invites_waiting=waiting, email_ready=settings.email_enabled
    )


def _family(db: Session, mine: FamilyMembers) -> FamilyOut:
    family = db.get(Families, mine.family_id)
    is_owner = mine.role == OWNER
    return FamilyOut(
        id=family.public_id,
        name=family.name,
        is_owner=is_owner,
        members=[
            MemberOut(
                id=item.row.public_id,
                name=item.name,
                username=item.user.username,
                role=item.row.role,
                joined_on=item.row.joined_at.astimezone(INDIA).date(),
                is_you=item.row.id == mine.id,
            )
            for item in family_service.members(db, family.id)
        ],
        invites=[_out(item) for item in _open(db, family.id)] if is_owner else [],
    )


def _open(db: Session, family_id: int) -> list[FamilyInvites]:
    return list(
        db.scalars(
            select(FamilyInvites)
            .where(FamilyInvites.family_id == family_id, FamilyInvites.status == PENDING)
            .order_by(FamilyInvites.id)
        )
    )


def _out(invite: FamilyInvites) -> InviteOut:
    return InviteOut(
        id=invite.public_id,
        who=invite.invited_as,
        sent_on=(invite.emailed_at or invite.created_at).astimezone(INDIA).date(),
        expires_on=invite.expires_at.astimezone(INDIA).date(),
        is_expired=_is_expired(invite),
        is_emailed=invite.emailed_at is not None,
    )


# ---------- Sending ----------


def _find(db: Session, user: Users, who: str) -> Users:
    found = user_service.find_by_username_or_email(db, who)
    if found is None or not found.is_active:
        raise NotFound(NOBODY)
    if found.id == user.id:
        raise InvalidRequest("This is you. Enter the username or email of somebody else.")
    return found


def look_up(db: Session, user: Users, who: str) -> PersonOut:
    """Who an invite would go to, so that it isn't sent to a stranger by a slip of the finger."""
    family_service.as_owner(db, user.id)
    member_search_limiter.take(user.public_id)
    return PersonOut(name=name_of(_find(db, user, who)), who=who.strip().lower())


def invite(db: Session, user: Users, who: str) -> InviteOut:
    family = family_service.as_owner(db, user.id)
    if not email_service.can_send():
        raise SourceUnavailable("Email is not set up on this server, so invites can't be sent.")
    member_search_limiter.take(user.public_id)
    person = _find(db, user, who)
    theirs = family_service.membership(db, person.id)
    if theirs is not None and theirs.family_id == family.id:
        raise Conflict("This person is already in your family")
    waiting = _open(db, family.id)
    if any(item.invited_user_id == person.id for item in waiting):
        raise Conflict("This person already has an invite. You can send it again from the list.")
    in_family = db.scalar(select(func.count()).select_from(FamilyMembers).where(FamilyMembers.family_id == family.id))
    if in_family + len(waiting) >= MOST_PEOPLE:
        raise Conflict(f"A family can have {MOST_PEOPLE} people, and open invites count too")
    row = FamilyInvites(
        family_id=family.id, invited_user_id=person.id, invited_by=user.id, invited_as=who.strip().lower()
    )
    return _send(db, row, family, user, person)


def send_again(db: Session, user: Users, invite_id: str) -> InviteOut:
    """With a new link. The one from before stops working."""
    family = family_service.as_owner(db, user.id)
    row = _sent_by_family(db, family, invite_id)
    person = db.get(Users, row.invited_user_id)
    if not person.is_active:
        raise NotFound(NOBODY)
    return _send(db, row, family, user, person)


def _send(db: Session, row: FamilyInvites, family: Families, user: Users, person: Users) -> InviteOut:
    """The invite is kept when its email fails, so it can be sent again."""
    inbox_limiter.check(person.public_id)
    invite_limiter.take(user.public_id)
    inbox_limiter.record(person.public_id)
    token = secrets.token_urlsafe(32)
    row.token_hash = _hash(token)
    row.invited_by = user.id
    row.expires_at = _now() + timedelta(days=DAYS)
    row.emailed_at = None
    db.add(row)
    inviter, family_name, address = name_of(user), family.name, person.email
    try:
        db.commit()  # before the email, so its link always works and no lock is held while it is sent
    except IntegrityError as exc:
        db.rollback()
        raise Conflict("This person already has an invite. You can send it again from the list.") from exc
    # After # the token stays in the browser: it never reaches a server's log or another site
    link = f"{settings.FRONTEND_URL.rstrip('/')}/invites#{token}"
    try:
        email_service.send_family_invite(address, inviter, family_name, link, DAYS)
    except SourceUnavailable as exc:
        log.warning("An invite was saved, but its email was not sent: %s", exc.message)
    else:
        row.emailed_at = _now()
        db.commit()
    return _out(row)


def _sent_by_family(db: Session, family: Families, invite_id: str) -> FamilyInvites:
    row = db.scalar(
        select(FamilyInvites).where(
            FamilyInvites.public_id == invite_id,
            FamilyInvites.family_id == family.id,
            FamilyInvites.status == PENDING,
        )
    )
    if row is None:
        raise NotFound("This invite was already answered or taken back")
    return row


def cancel(db: Session, user: Users, invite_id: str) -> None:
    family = family_service.as_owner(db, user.id)
    row = _sent_by_family(db, family, invite_id)
    row.status, row.answered_at = CANCELLED, _now()
    db.commit()


# ---------- Answering ----------


def _by_token(db: Session, user: Users, token: str) -> tuple[FamilyInvites, Families]:
    """The invite behind a link, with its family locked, if it is for this user and still open."""
    invite_link_limiter.take(user.public_id)
    query = select(FamilyInvites).where(FamilyInvites.token_hash == _hash(token))
    row = db.scalar(query)
    if row is None:
        raise NotFound(NO_INVITE)
    if row.invited_user_id != user.id:
        raise NotAllowed("This invite is for another account. Log in with the one it was sent to.")
    family = family_service.lock(db, row.family_id)
    row = db.scalar(query.execution_options(populate_existing=True))  # it may have changed while waiting for the lock
    if family is None or row is None:
        raise NotFound(NO_INVITE)
    if row.status == ACCEPTED:
        raise Conflict("You have already accepted this invite")
    if row.status != PENDING or _is_expired(row):
        raise NotFound(NO_INVITE)
    return row, family


def view(db: Session, user: Users, token: str) -> InviteView:
    row, family = _by_token(db, user, token)
    mine = family_service.membership(db, user.id)
    return InviteView(
        id=row.public_id,
        family_name=family.name,
        invited_by=name_of(db.get(Users, row.invited_by)),
        members=[item.name for item in family_service.members(db, family.id)],
        expires_on=row.expires_at.astimezone(INDIA).date(),
        leaves_first=db.get(Families, mine.family_id).name if mine and mine.family_id != family.id else None,
    )


def accept(db: Session, user: Users, token: str) -> None:
    row, family = _by_token(db, user, token)
    if family_service.membership(db, user.id) is not None:
        raise Conflict("You are already in a family. Leave it first, then open the link again.")
    db.add(FamilyMembers(family_id=family.id, user_id=user.id, role=MEMBER))
    row.status, row.answered_at = ACCEPTED, _now()
    try:
        db.commit()
    except IntegrityError as exc:  # accepted another invite at the same moment
        db.rollback()
        raise Conflict("You are already in a family. Leave it first, then open the link again.") from exc


def decline(db: Session, user: Users, token: str) -> None:
    row, _ = _by_token(db, user, token)
    row.status, row.answered_at = DECLINED, _now()
    db.commit()

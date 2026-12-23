"""A family: who is in it, and how it is started, renamed and left."""

from collections.abc import Sequence
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import Conflict, NotAllowed, NotFound
from app.models import Families, FamilyMembers, Users
from app.services.email_service import one_line

OWNER, MEMBER = "OWNER", "MEMBER"
MOST_PEOPLE = 10  # members and open invites together
NO_FAMILY = "You are not in a family"


@dataclass(frozen=True)
class Member:
    row: FamilyMembers
    user: Users

    @property
    def name(self) -> str:
        return name_of(self.user)


def name_of(user: Users) -> str:
    """How others see somebody. Never their email address."""
    full = one_line(" ".join(filter(None, (user.first_name, user.last_name))))
    return full or user.username or "Somebody"


def membership(db: Session, user_id: int) -> FamilyMembers | None:
    return db.scalar(select(FamilyMembers).where(FamilyMembers.user_id == user_id))


def own_membership(db: Session, user_id: int) -> FamilyMembers:
    found = membership(db, user_id)
    if found is None:
        raise NotFound(NO_FAMILY)
    return found


def lock(db: Session, family_id: int) -> Families | None:
    """Everything that changes who is in a family takes turns, so two changes at once can't miss each other."""
    return db.scalar(
        select(Families).where(Families.id == family_id).with_for_update().execution_options(populate_existing=True)
    )


def as_owner(db: Session, user_id: int) -> Families:
    """The user's family, locked for a change, if they are its owner."""
    family = lock(db, own_membership(db, user_id).family_id)
    mine = db.scalar(
        select(FamilyMembers).where(FamilyMembers.user_id == user_id).execution_options(populate_existing=True)
    )
    if family is None or mine is None or mine.family_id != family.id:
        raise NotFound(NO_FAMILY)
    if mine.role != OWNER:
        raise NotAllowed("Only the person who runs the family can do this")
    return family


def members(db: Session, family_id: int) -> list[Member]:
    """Oldest first. Somebody whose account is disabled is left out."""
    found = db.execute(
        select(FamilyMembers, Users)
        .join(Users, Users.id == FamilyMembers.user_id)
        .where(FamilyMembers.family_id == family_id, Users.is_active.is_not(False))
        .order_by(FamilyMembers.joined_at, FamilyMembers.id)
    )
    return [Member(row, user) for row, user in found]


def of_user(db: Session, user_id: int) -> Sequence[Member]:
    """The user's own family. Every view of the family's money starts here, so nobody sees another family."""
    return members(db, own_membership(db, user_id).family_id)


def start(db: Session, user: Users, name: str) -> None:
    if membership(db, user.id) is not None:
        raise Conflict("You are already in a family. Leave it first to start another.")
    family = Families(name=name)
    db.add(family)
    db.flush()
    db.add(FamilyMembers(family_id=family.id, user_id=user.id, role=OWNER))
    try:
        db.commit()
    except IntegrityError as exc:  # pressed twice
        db.rollback()
        raise Conflict("You are already in a family. Leave it first to start another.") from exc


def rename(db: Session, user: Users, name: str) -> None:
    as_owner(db, user.id).name = name
    db.commit()


def remove(db: Session, user: Users, member_id: str) -> None:
    """Leave, or take somebody else out as the owner."""
    mine = own_membership(db, user.id)
    if member_id == mine.public_id:
        leave(db, user.id)
        db.commit()
        return
    family = as_owner(db, user.id)
    other = db.scalar(
        select(FamilyMembers).where(FamilyMembers.public_id == member_id, FamilyMembers.family_id == family.id)
    )
    if other is None:
        raise NotFound("This person is not in your family")
    db.delete(other)
    db.commit()


def leave(db: Session, user_id: int) -> None:
    """Without a commit, because closing an account does this too. A family always has an owner, and ends with its
    last member."""
    mine = membership(db, user_id)
    if mine is None:
        return
    family = lock(db, mine.family_id)
    was_owner = mine.role == OWNER
    db.delete(mine)
    db.flush()
    left = db.scalars(
        select(FamilyMembers)
        .where(FamilyMembers.family_id == family.id)
        .order_by(FamilyMembers.joined_at, FamilyMembers.id)
    ).all()
    if not left:
        db.delete(family)
    elif was_owner:
        left[0].role = OWNER

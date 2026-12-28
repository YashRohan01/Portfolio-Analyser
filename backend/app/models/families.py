from sqlalchemy import (
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    func,
    text,
)

from app.db.base import Base
from app.models.public_id import HasPublicId


class Families(HasPublicId, Base):
    """People who see each other's holdings."""

    __tablename__ = "families"

    id = Column(Integer, primary_key=True)
    name = Column(String(60), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())


class FamilyMembers(HasPublicId, Base):
    """A row exists only for somebody who started the family or accepted an invite to it."""

    __tablename__ = "family_members"
    __table_args__ = (
        CheckConstraint("role IN ('OWNER', 'MEMBER')", name="ck_family_members_role"),
        Index("ix_family_members_family", "family_id"),
    )

    id = Column(Integer, primary_key=True)
    family_id = Column(Integer, ForeignKey("families.id", ondelete="CASCADE"), nullable=False)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, unique=True)  # one family at a time
    role = Column(String, nullable=False)
    joined_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())


class FamilyInvites(HasPublicId, Base):
    """An invite is accepted with the link in its email. Only a hash of the link's token is kept."""

    __tablename__ = "family_invites"
    __table_args__ = (
        CheckConstraint("status IN ('PENDING', 'ACCEPTED', 'DECLINED', 'CANCELLED')", name="ck_family_invites_status"),
        Index("ix_family_invites_invited_user", "invited_user_id"),
        Index(
            "uq_family_invites_pending",
            "family_id",
            "invited_user_id",
            unique=True,
            postgresql_where=text("status = 'PENDING'"),
        ),
    )

    id = Column(Integer, primary_key=True)
    family_id = Column(Integer, ForeignKey("families.id", ondelete="CASCADE"), nullable=False)
    invited_user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    invited_by = Column(Integer, ForeignKey("users.id"), nullable=False)
    invited_as = Column(String, nullable=False)  # the username or email that was typed, so nothing else is shown
    token_hash = Column(String(64), nullable=False, unique=True)
    status = Column(String, nullable=False, server_default="PENDING", default="PENDING")
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    expires_at = Column(DateTime(timezone=True), nullable=False)
    emailed_at = Column(DateTime(timezone=True))  # empty when the email could not be sent
    answered_at = Column(DateTime(timezone=True))


def _one_choice(*columns: str) -> Index:
    """Of a user, about one thing, for one person or for everybody."""
    name = columns[-1]
    where = text(f"{name} IS NOT NULL")
    return Index(
        f"uq_family_privacy_{name}", *columns, text("coalesce(viewer_id, 0)"), unique=True, postgresql_where=where
    )


class FamilyPrivacy(Base):
    """What a user keeps from their family: a whole investment, or one transaction. No row means it is shown.

    A row with a viewer is for that person only, and counts instead of the one for everybody. It is about the person and
    not their place in the family, so somebody who leaves and comes back sees no more than before.
    """

    __tablename__ = "family_privacy"
    __table_args__ = (
        CheckConstraint(
            "level IN ('HIDDEN', 'LEFT_OUT') OR (level = 'SHOWN' AND viewer_id IS NOT NULL)",
            name="ck_family_privacy_level",
        ),
        CheckConstraint(
            "num_nonnulls(scheme_code, stock_id, investment_id, transaction_id, stock_transaction_id, entry_id) = 1",
            name="ck_family_privacy_one_thing",
        ),
        CheckConstraint("viewer_id <> user_id", name="ck_family_privacy_viewer"),
        _one_choice("user_id", "scheme_code"),
        _one_choice("user_id", "stock_id"),
        _one_choice("investment_id"),
        _one_choice("transaction_id"),
        _one_choice("stock_transaction_id"),
        _one_choice("entry_id"),
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    viewer_id = Column(Integer, ForeignKey("users.id"))  # none for everybody
    level = Column(String, nullable=False)  # HIDDEN: its amount still counts. LEFT_OUT: that doesn't either
    scheme_code = Column(Integer, ForeignKey("mutual_funds.scheme_code"))  # everything in this fund, also later
    stock_id = Column(Integer, ForeignKey("stocks.id"))
    investment_id = Column(Integer, ForeignKey("investments.id", ondelete="CASCADE"))
    transaction_id = Column(Integer, ForeignKey("transactions.id", ondelete="CASCADE"))
    stock_transaction_id = Column(Integer, ForeignKey("stock_transactions.id", ondelete="CASCADE"))
    entry_id = Column(Integer, ForeignKey("investment_entries.id", ondelete="CASCADE"))

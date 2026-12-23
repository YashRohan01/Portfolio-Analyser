from sqlalchemy import CheckConstraint, Column, DateTime, ForeignKey, Index, Integer, String, func, text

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

from sqlalchemy import BigInteger, CheckConstraint, Column, DateTime, ForeignKey, Index, Integer, String, func
from sqlalchemy.dialects.postgresql import ARRAY, JSONB

from app.db.base import Base
from app.models.public_id import HasPublicId


class Activities(HasPublicId, Base):
    """One thing that was done: by the user, by the app on its own, or an undo of earlier ones."""

    __tablename__ = "activities"
    __table_args__ = (
        CheckConstraint("kind IN ('USER', 'APP', 'UNDO', 'PUT_BACK')", name="ck_activities_kind"),
        CheckConstraint("(kind IN ('UNDO', 'PUT_BACK')) = (undid IS NOT NULL)", name="ck_activities_undid"),
        Index("ix_activities_user", "user_id", "id"),
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    kind = Column(String, nullable=False)
    action = Column(String, nullable=False)  # the endpoint or job, such as transactions.add_transaction
    undid = Column(ARRAY(Integer))  # the activities that an UNDO took back, or that a PUT_BACK brought back
    undone_by_id = Column(Integer, ForeignKey("activities.id"))  # empty while it counts
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())


class ActivityChanges(Base):
    """One row that an activity added, changed or deleted. Database triggers write these, never the app."""

    __tablename__ = "activity_changes"
    __table_args__ = (
        CheckConstraint("op IN ('INSERT', 'UPDATE', 'DELETE')", name="ck_activity_changes_op"),
        Index("ix_activity_changes_activity", "activity_id", "id"),
        Index("ix_activity_changes_row", "table_name", "row_key"),
    )

    id = Column(BigInteger, primary_key=True)
    activity_id = Column(Integer, ForeignKey("activities.id", ondelete="CASCADE"), nullable=False)
    table_name = Column(String, nullable=False)
    row_key = Column(String, nullable=False)  # the primary key as text, with commas if it has several columns
    op = Column(String, nullable=False)
    old = Column(JSONB)  # the whole row as it was
    new = Column(JSONB)  # the whole row if it was added, otherwise only the columns that changed

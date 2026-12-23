from sqlalchemy import JSON, Boolean, CheckConstraint, Column, DateTime, ForeignKey, Index, Integer, String, func

from app.db.base import Base
from app.models.public_id import HasPublicId


class VoiceRequests(HasPublicId, Base):
    """One spoken transaction: the words and what was made of them. The recording itself is never kept."""

    __tablename__ = "voice_requests"
    __table_args__ = (
        CheckConstraint("button IN ('EXPENSE', 'INCOME', 'TRANSFER')", name="ck_voice_requests_button"),
        CheckConstraint("status IN ('STARTED', 'FILLED', 'SILENT', 'FAILED')", name="ck_voice_requests_status"),
        Index("ix_voice_requests_user_created", "user_id", "created_at"),
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    button = Column(String)  # empty when one button was for every type
    status = Column(String, nullable=False, server_default="STARTED", default="STARTED")
    transcript = Column(String)
    fields = Column(JSON)  # the form as it was filled in
    is_saved = Column(Boolean, nullable=False, server_default="false", default=False)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

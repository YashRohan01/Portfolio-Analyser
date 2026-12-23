from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, func

from app.db.base import Base


class RefreshTokens(Base):
    """One row per issued refresh token. Only a hash is stored, never the token."""

    __tablename__ = "refresh_tokens"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    token_hash = Column(String(64), unique=True, nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    revoked_at = Column(DateTime(timezone=True))
    # The token this one was swapped for. That one keeps working until this one is used, in case the answer got lost
    parent_id = Column(Integer, ForeignKey("refresh_tokens.id"), index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

from sqlalchemy import Boolean, CheckConstraint, Column, DateTime, Integer, String, func

from app.db.base import Base
from app.models.public_id import HasPublicId


class Users(HasPublicId, Base):
    __tablename__ = "users"
    __table_args__ = (CheckConstraint("username ~ '^[a-z][a-z0-9_-]{2,29}$'", name="ck_users_username"),)

    id = Column(Integer, primary_key=True)
    email = Column(String, unique=True, nullable=False)
    username = Column(String(30), unique=True)  # empty until the user picks one, right after the first login
    password_hash = Column(String)  # empty for accounts that only use Google
    google_sub = Column(String, unique=True)  # Google's permanent id for the person
    first_name = Column(String)
    last_name = Column(String)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    modified_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    # Made with a password, but nobody has shown yet that the email address is theirs. Until then it can't be used.
    awaits_confirmation = Column(Boolean, default=False, server_default="false", nullable=False)
    is_active = Column(Boolean, default=True, server_default="true")

    @property
    def has_password(self) -> bool:
        return self.password_hash is not None

    @property
    def google_linked(self) -> bool:
        return self.google_sub is not None

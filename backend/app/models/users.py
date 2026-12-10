from app.database import Base
from sqlalchemy import Column, Integer, String, Boolean, DateTime, ForeignKey, Double
from datetime import datetime

class Users(Base):
    __tablename__ = 'users'
    id = Column(Integer, primary_key=True, index = True)
    email = Column(String, unique=True)
    password_hash = Column(String)
    first_name = Column(String)
    last_name = Column(String)
    created_at = Column(DateTime, default=datetime.now())
    modified_at = Column(DateTime, default=datetime.now())
    is_active = Column(Boolean, default=True)
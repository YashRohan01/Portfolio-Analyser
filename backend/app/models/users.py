from database import Base
from sqlalchemy import Column, Integer, String, Boolean, DateTime, ForeignKey, Double, func
from datetime import datetime

class Users(Base):
    __tablename__ = 'users'
    id = Column(Integer, primary_key=True, index = True)
    email = Column(String, unique=True)
    password_hash = Column(String)
    first_name = Column(String)
    last_name = Column(String)
    created_at = Column(DateTime, server_default=func.now())
    modified_at = Column(DateTime, server_default=func.now(),onupdate=func.now())
    is_active = Column(Boolean, default=True)
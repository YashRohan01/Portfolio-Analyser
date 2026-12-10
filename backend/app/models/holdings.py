from app.database import Base
from sqlalchemy import Column, Integer, String, Boolean, DateTime, ForeignKey, Double
from datetime import datetime

class Holdings(Base):
    __tablename__ = 'holdings'
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey('users.id'))
    scheme_code = Column(Integer, ForeignKey('mutual_funds.scheme_code'))
    total_units = Column(Double)
    invested_amount = Column(Double)
    avg_nav = Column(Double)
    updated_at = Column(DateTime)

from app.database import Base
from sqlalchemy import Column, Integer, String, Boolean, DateTime, ForeignKey, Double
from datetime import datetime

class SIPS(Base):
    __tablename__='sips'
    id=Column(Integer,primary_key=True)
    user_id=Column(Integer,ForeignKey('users.id'))
    scheme_code=Column(Integer,ForeignKey('mutual_funds.scheme_code'))
    amount =Column(Double)
    frequency=Column(String)
    sip_day=Column(Integer)
    start_date=Column(DateTime)
    end_date=Column(DateTime,nullable=True)
    status=Column(String)
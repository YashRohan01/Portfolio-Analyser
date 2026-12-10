from app.database import Base
from sqlalchemy import Column, Integer, String, Boolean, DateTime, ForeignKey, Double
from datetime import datetime

class Transactions(Base):
    __tablename__ = 'transactions'

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey('users.id'))
    scheme_code = Column(Integer, ForeignKey('mutual_funds.scheme_code'))
    sip_id = Column(Integer, ForeignKey('sips.id'))
    txn_type = Column(String)
    txn_date = Column(DateTime)
    amount = Column(Double)
    nav = Column(Double)
    units = Column(Double)
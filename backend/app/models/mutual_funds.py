from app.database import Base
from sqlalchemy import Column, Integer, String, Boolean, DateTime, ForeignKey, Double
from datetime import datetime

class Mutual_Funds(Base):
    __tablename__ = 'mutual_funds'

    scheme_code = Column(Integer, primary_key=True)
    scheme_name = Column(String)
    fund_house = Column(String)
    category = Column(String)
    latest_nav = Column(Double)
    latest_nav_date = Column(DateTime)
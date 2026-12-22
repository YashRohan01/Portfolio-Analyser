from sqlalchemy import Column, Date, Integer, String

from app.db.base import Base
from app.models.types import PRICE


class Mutual_Funds(Base):
    __tablename__ = "mutual_funds"

    scheme_code = Column(Integer, primary_key=True)
    scheme_name = Column(String)
    fund_house = Column(String)
    category = Column(String)
    latest_nav = Column(PRICE)
    latest_nav_date = Column(Date)

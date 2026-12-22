from sqlalchemy import Column, Date, ForeignKey, Integer, String

from app.db.base import Base
from app.models.types import MONEY


class SIPS(Base):
    __tablename__ = "sips"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    scheme_code = Column(Integer, ForeignKey("mutual_funds.scheme_code"), nullable=False)
    amount = Column(MONEY)
    frequency = Column(String)
    sip_day = Column(Integer)
    start_date = Column(Date)
    end_date = Column(Date)
    status = Column(String)

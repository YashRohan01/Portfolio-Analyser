from sqlalchemy import Column, Date, Integer, String

from app.db.base import Base
from app.models.types import PRICE


class Mutual_Funds(Base):
    __tablename__ = "mutual_funds"

    scheme_code = Column(Integer, primary_key=True)
    scheme_name = Column(String)
    variant = Column(String)  # plan and option, only where AMFI leaves them out of the name
    fund_house = Column(String)
    category = Column(String)
    latest_nav = Column(PRICE)
    latest_nav_date = Column(Date)

    @property
    def plan_is_worked_out(self) -> bool:
        return self.variant is not None

    @property
    def full_name(self) -> str:
        """The name with its plan and option, so two plans of one scheme can be told apart."""
        name = self.scheme_name or f"Scheme {self.scheme_code}"
        return f"{name} - {self.variant}" if self.variant else name

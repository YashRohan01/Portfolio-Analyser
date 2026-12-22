"""Exact decimal column types. Money and units are never stored as floats."""

from sqlalchemy import Numeric

MONEY = Numeric(20, 2)
UNITS = Numeric(24, 6)
PRICE = Numeric(20, 6)
RATE = Numeric(7, 4)

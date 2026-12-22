"""Dates in Indian time, because NAVs, markets and SIPs all follow it. Servers often run in UTC."""

from datetime import date, datetime
from zoneinfo import ZoneInfo

INDIA = ZoneInfo("Asia/Kolkata")


def today() -> date:
    return datetime.now(INDIA).date()

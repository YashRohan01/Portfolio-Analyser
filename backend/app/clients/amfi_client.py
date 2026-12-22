"""Reads the list of all mutual funds that AMFI publishes every day."""

from decimal import Decimal, InvalidOperation

import requests

from app.calculations.fund_plans import ListedFund
from app.core.config import settings
from app.core.errors import SourceUnavailable


def fetch_funds() -> list[ListedFund]:
    try:
        response = requests.get(settings.AMFI_NAV_URL, timeout=60)
        response.raise_for_status()
    except requests.RequestException as exc:
        raise SourceUnavailable("AMFI is not answering. Try again in a while.") from exc
    funds = []
    for line in response.content.decode("utf-8", errors="replace").splitlines():
        parts = [part.strip() for part in line.split(";")]
        if len(parts) != 8:
            continue
        code, payout_isin, reinvest_isin, name, plan, option, nav, _ = parts
        try:
            funds.append(
                ListedFund(int(code), name, plan, option, len(payout_isin) > 1, len(reinvest_isin) > 1, Decimal(nav))
            )
        except (ValueError, InvalidOperation):
            continue  # the heading, or a fund without a NAV
    return funds

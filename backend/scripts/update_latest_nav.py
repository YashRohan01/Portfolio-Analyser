"""Fetch the latest NAV of every fund from AMFI and save it to mutual_funds.

Run by hand from backend/:   python scripts/update_latest_nav.py
Runs daily through:          .github/workflows/daily-nav-refresh.yml
"""

import os
import re
from datetime import datetime
from pathlib import Path
import psycopg2
import requests
from dotenv import load_dotenv
from psycopg2.extras import execute_values

from update_nav_history import PROGRESS_FILE, update_history

AMFI_URL = "https://www.amfiindia.com/spages/NAVAll.txt"
MIN_FUNDS = 10000

CATEGORY_LINE = re.compile(r"^(?:Open Ended|Close Ended|Interval Fund) Schemes\s*\((.*)\)$")

# New funds are added and latest nav for existing mutual funds
UPSERT_SQL = """
    INSERT INTO mutual_funds AS mf
        (scheme_code, scheme_name, fund_house, category, latest_nav, latest_nav_date)
    VALUES %s
    ON CONFLICT (scheme_code) DO UPDATE SET
        fund_house      = EXCLUDED.fund_house,
        category        = EXCLUDED.category,
        latest_nav      = EXCLUDED.latest_nav,
        latest_nav_date = EXCLUDED.latest_nav_date
    WHERE (mf.latest_nav_date IS NULL OR EXCLUDED.latest_nav_date >= mf.latest_nav_date)
      AND (mf.fund_house, mf.category, mf.latest_nav, mf.latest_nav_date)
          IS DISTINCT FROM
          (EXCLUDED.fund_house, EXCLUDED.category, EXCLUDED.latest_nav, EXCLUDED.latest_nav_date)
    RETURNING scheme_code
"""

def download_navs() -> str:
    response = requests.get(AMFI_URL, timeout=60)
    response.raise_for_status()
    return response.content.decode("utf-8")

def parse_navs(text: str) -> list[tuple]:
    """
    Turn AMFI's text file into rows for mutual funds
    """
    funds = {}
    category = funds_house = None

    for line in text.splitlines()[1:]: #exclude the header
        line = line.strip()
        if not line:
            continue
        if ";" not in line:  # a category or fund house heading
            match = CATEGORY_LINE.match(line)
            if match:
                # AMFI doesn't repeat the fund house if it's the same as in the
                # section above, so fund_house is deliberately not reset here.
                category = " ".join(match[1].split())
            else:
                fund_house = " ".join(line.split())
            continue

        code, _, _, name, plan, option, nav, nav_date = [p.strip() for p in line.split(";")]
        try:
            nav = float(nav)
        except ValueError:  # "N.A." means no NAV was published
            continue

        scheme_code = int(code)
        funds[scheme_code] = (
            scheme_code,
            " - ".join(part for part in (name, plan, option) if part),
            fund_house,
            category,
            nav,
            datetime.strptime(nav_date, "%d-%b-%Y"),
        )

    return list(funds.values())

def save_navs(database_url: str, funds: list[tuple]) -> int:
    # psycopg2 doesn't understand SQLAlchemy's "postgresql+psycopg2://" prefix
    connection = psycopg2.connect(database_url.replace("+psycopg2", "", 1))
    try:
        with connection, connection.cursor() as cursor:  # commits, or rolls back on error
            changed = execute_values(cursor, UPSERT_SQL, funds, page_size=1000, fetch=True)
        return len(changed)
    finally:
        connection.close()

def main() -> None:
    # Uses backend/.env on your laptop. On GitHub, DATABASE_URL comes from a secret.
    load_dotenv(Path(__file__).resolve().parents[1] / ".env")
    database_url = os.getenv("DATABASE_URL")
    if not database_url:
        raise SystemExit("DATABASE_URL is not set")

    funds = parse_navs(download_navs())
    if len(funds) < MIN_FUNDS:
        raise SystemExit(f"Only got {len(funds)} funds from AMFI, so nothing was saved")

    changed = save_navs(database_url, funds)
    print(f"Read {len(funds)} funds from AMFI, added or updated {changed}")

    if PROGRESS_FILE.exists():
        print(f"Added {update_history()} NAVs to the history files")


if __name__ == "__main__":
    main()
import time
from collections import defaultdict
from datetime import date, datetime, timedelta
from functools import cache
from pathlib import Path

import requests

HISTORY_URL = "https://portal.amfiindia.com/DownloadNAVHistoryReport_Po.aspx"
HISTORY_DIR = Path(__file__).resolve().parents[1] / "data" / "nav_history"
PROGRESS_FILE = HISTORY_DIR / "_last_date.txt"  # how far we've got

FIRST_DATE = date(2006, 4, 1)  # AMFI's history starts here
OVERLAP = timedelta(days=10)   # look back a little, as some NAVs are published late

@cache
def to_iso(text: str) -> str:
    """'15-Dec-2026' -> '2026-12-15'"""
    return datetime.strptime(text, "%d-%b-%Y").date().isoformat()

"""Keep every fund's NAV history in data/nav_history/{scheme_code}.csv.

First run:   downloads everything since April 2006.
Later runs:  fetch only what's new and append it.
If it stops halfway, run it again and it carries on from there.

Run from backend/:   python scripts/update_nav_history.py
"""

import time
from collections import defaultdict
from datetime import date, datetime, timedelta
from functools import cache
from pathlib import Path

import requests

HISTORY_URL = "https://portal.amfiindia.com/DownloadNAVHistoryReport_Po.aspx"
HISTORY_DIR = Path(__file__).resolve().parents[1] / "data" / "nav_history"
PROGRESS_FILE = HISTORY_DIR / "_last_date.txt"  # how far we've got

FIRST_DATE = date(2006, 4, 1)  # AMFI's history starts here
OVERLAP = timedelta(days=10)   # look back a little, as some NAVs are published late


@cache
def to_iso(text: str) -> str:
    """'15-Dec-2026' -> '2026-12-15'"""
    return datetime.strptime(text, "%d-%b-%Y").date().isoformat()


def download(start: date, end: date) -> str:
    """Get AMFI's report for a date range, trying three times."""
    params = {"frmdt": start.strftime("%d-%b-%Y"), "todt": end.strftime("%d-%b-%Y")}
    for attempt in range(1, 4):
        try:
            response = requests.get(HISTORY_URL, params=params, timeout=300)
            response.raise_for_status()
            if "No data found" in response.text:  # e.g. today's NAVs aren't out yet
                return ""
            if not response.text.startswith("Scheme Code;"):
                raise ValueError("AMFI didn't return a NAV report")
            return response.text
        except (requests.RequestException, ValueError):
            if attempt == 3:
                raise
            time.sleep(10 * attempt)

def parse(text: str):
    """Yield (scheme_code, date, nav) for each row of the report."""
    for line in text.splitlines()[1:]:  # skip the header
        if ";" not in line:  # blank line, category or fund house heading
            continue
        fields = line.split(";")
        code, nav, nav_date = fields[0].strip(), fields[-2].strip(), fields[-1].strip()
        try:
            float(nav)
        except ValueError:  # "N.A." means no NAV that day
            continue
        yield int(code), to_iso(nav_date), nav

def last_saved_date(path: Path) -> str:
    """Read the date from the last line of a fund's file."""
    if not path.exists():
        return ""
    with path.open("rb") as file:
        file.seek(max(0, path.stat().st_size - 100))
        return file.read().decode().splitlines()[-1].split(",")[1]

def append_fund(scheme_code: int, navs: dict[str, str]) -> int:
    """Add a fund's new NAVs to its file. Dates already saved are skipped."""
    path = HISTORY_DIR / f"{scheme_code}.csv"
    last_date = last_saved_date(path)
    new_dates = sorted(day for day in navs if day > last_date)
    if not new_dates:
        return 0

    lines = [f"{scheme_code},{day},{navs[day]}\n" for day in new_dates]
    if not last_date:
        lines.insert(0, "scheme_code,date,nav\n")
    with path.open("a", encoding="utf-8", newline="") as file:
        file.write("".join(lines))
    return len(new_dates)

def update_history() -> int:
    """Bring nav_history up to date and return how many NAVs were added."""
    HISTORY_DIR.mkdir(parents=True, exist_ok=True)
    start = FIRST_DATE
    if PROGRESS_FILE.exists():
        start = max(FIRST_DATE, date.fromisoformat(PROGRESS_FILE.read_text().strip()) - OVERLAP)

    today = date.today()
    total = 0
    while start <= today:
        # Download month by month, but write once per year so each file is opened less
        year_end = min(date(start.year, 12, 31), today)
        funds = defaultdict(dict)
        while start <= year_end:
            next_month = (start.replace(day=1) + timedelta(days=32)).replace(day=1)
            end = min(next_month - timedelta(days=1), year_end)
            print(f"Downloading {start} to {end}", flush=True)
            for scheme_code, day, nav in parse(download(start, end)):
                funds[scheme_code][day] = nav
            start = end + timedelta(days=1)

        added = sum(append_fund(code, navs) for code, navs in funds.items())
        PROGRESS_FILE.write_text(year_end.isoformat())
        total += added
        print(f"Saved up to {year_end}: {added} new NAVs", flush=True)

    return total

if __name__ == "__main__":
    print(f"Done, added {update_history()} NAVs")
"""Looks up NAVs in the nav_history CSV files, one file per fund.

The files come from scripts/update_nav_history.py. A file that is too old for the question
gets the newer NAVs from AMFI. A fund without a file gets its whole history from mfapi.in first.
"""

import csv
import logging
import os
import tempfile
import threading
import time
from collections.abc import Callable
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation
from functools import lru_cache
from pathlib import Path

from app.calculations.price_series import PriceSeries
from app.clients import amfi_client, mfapi_client
from app.core.config import settings
from app.core.errors import Conflict, InvalidRequest, SourceUnavailable
from app.services import kept_answers
from app.utils.dates import today

log = logging.getLogger(__name__)

Point = tuple[date, Decimal]

RETRY_AFTER_SECONDS = 3 * 3600
RETRY_AFTER_ERROR_SECONDS = 60

_fetch_lock = threading.Lock()


class NavNotPublished(Conflict):
    """The date is fine, but its NAV is not out yet."""


def _path(scheme_code: int) -> Path:
    return settings.NAV_HISTORY_DIR / f"{int(scheme_code)}.csv"


@lru_cache(maxsize=256)
def _read_file(path: Path, modified: int, size: int) -> PriceSeries:
    """`modified` and `size` are only there so that a changed file is read again."""
    points = []
    with path.open(encoding="utf-8", newline="") as file:
        for row in csv.DictReader(file):
            try:
                day, nav = date.fromisoformat(row["date"]), Decimal(row["nav"])
            except (KeyError, TypeError, ValueError, InvalidOperation):
                continue  # a line that is still being written
            if nav > 0:
                points.append((day, nav))
    return PriceSeries(points)


def _saved(scheme_code: int) -> PriceSeries:
    path = _path(scheme_code)
    try:
        info = path.stat()
    except FileNotFoundError:
        return PriceSeries([])
    return _read_file(path, info.st_mtime_ns, info.st_size)


def _save(scheme_code: int, series: PriceSeries) -> None:
    """Write to a temporary file, then swap it in, so nobody reads a half-written file."""
    settings.NAV_HISTORY_DIR.mkdir(parents=True, exist_ok=True)
    handle, temporary = tempfile.mkstemp(dir=settings.NAV_HISTORY_DIR, suffix=".tmp")
    with os.fdopen(handle, "w", encoding="utf-8", newline="") as file:
        file.write("scheme_code,date,nav\n")
        file.writelines(f"{scheme_code},{day},{nav}\n" for day, nav in zip(series.dates, series.prices, strict=True))
    os.replace(temporary, _path(scheme_code))
    kept_answers.prices_changed()


class _Source:
    """An outside source of NAVs, asked at most once every few hours per fund."""

    def __init__(self, name: str) -> None:
        self.name = name
        self._answered: dict[int, float] = {}
        self._failed: float | None = None  # so a dashboard of 20 funds doesn't wait for 20 timeouts

    def ask(self, scheme_code: int, fetch: Callable[[], list[Point]]) -> list[Point]:
        """Its NAVs, or none if it gave its answer for this fund a short while ago."""
        answered = self._answered.get(scheme_code)
        if answered is not None and time.monotonic() - answered < RETRY_AFTER_SECONDS:
            return []
        if self._failed is not None and time.monotonic() - self._failed < RETRY_AFTER_ERROR_SECONDS:
            raise SourceUnavailable(f"The NAV source ({self.name}) is not answering. Try again in a minute.")
        try:
            points = fetch()
        except SourceUnavailable:
            self._failed = time.monotonic()
            raise
        self._failed = None
        self._answered[scheme_code] = time.monotonic()
        return points

    def forget(self) -> None:
        self._answered.clear()
        self._failed = None


_mfapi, _amfi = _Source("mfapi.in"), _Source("AMFI")


def _with_amfi(scheme_code: int, series: PriceSeries) -> PriceSeries:
    """With the NAVs AMFI published since the last one."""
    start = series.last_date + timedelta(days=1)
    if start > today():
        return series
    return series.with_points(_amfi.ask(scheme_code, lambda: amfi_client.fetch_history(scheme_code, start, today())))


def _with_mfapi(scheme_code: int, series: PriceSeries) -> PriceSeries:
    return series.with_points(_mfapi.ask(scheme_code, lambda: mfapi_client.fetch_history(scheme_code)))


def _ask_sources(scheme_code: int, saved: PriceSeries) -> PriceSeries:
    """New NAVs come from AMFI, and from mfapi only when AMFI doesn't answer.

    A whole history comes from mfapi, in 2 seconds. AMFI gives less than five years at a time and needs about 40.
    """
    if saved and today() - saved.last_date < amfi_client.LONGEST_HISTORY:
        try:
            return _with_amfi(scheme_code, saved)
        except SourceUnavailable as exc:
            log.warning("Asking mfapi for the NAVs of %s: %s", scheme_code, exc.message)
            return _with_mfapi(scheme_code, saved)
    series = _with_mfapi(scheme_code, saved)
    if series:
        try:
            return _with_amfi(scheme_code, series)
        except SourceUnavailable as exc:
            log.warning("No newer NAVs for %s: %s", scheme_code, exc.message)
    return series


def _fetch(scheme_code: int) -> PriceSeries:
    """Add the NAVs that are missing to the file."""
    with _fetch_lock:
        saved = _saved(scheme_code)
        series = _ask_sources(scheme_code, saved)
        if len(series.dates) > len(saved.dates):
            _save(scheme_code, series)
        return series


def forget_fetches() -> None:
    """Let the next lookup ask both sources again. The daily job calls this."""
    _mfapi.forget()
    _amfi.forget()


def history(scheme_code: int, until: date | None = None) -> PriceSeries:
    """A fund's NAVs. Fetches more only if there are none, or none from `until` onwards."""
    series = _saved(scheme_code)
    if series and (until is None or series.last_date >= until):
        return series
    try:
        return _fetch(scheme_code)
    except SourceUnavailable:
        if series:
            return series  # older NAVs are better than none
        raise


def history_or_empty(scheme_code: int, until: date | None = None) -> PriceSeries:
    """For graphs, which still work without a price history."""
    try:
        return history(scheme_code, until)
    except SourceUnavailable:
        return PriceSeries([])


def refresh(scheme_code: int, today: date) -> PriceSeries:
    return history(scheme_code, until=today - timedelta(days=1))


def nav_for_purchase(scheme_code: int, day: date) -> tuple[date, Decimal]:
    """The NAV for money invested on a day: that day's, or the next one after a holiday."""
    series = history(scheme_code, until=day)
    if not series:
        raise InvalidRequest("No NAV history was found for this fund")
    if day < series.first_date:
        raise InvalidRequest(f"This fund's first NAV is from {series.first_date:%d %b %Y}. Pick that date or later.")
    found = series.on_or_after(day)
    if found is None:
        raise NavNotPublished(
            f"The NAV for {day:%d %b %Y} isn't published yet. The latest one is from {series.last_date:%d %b %Y}."
        )
    return found

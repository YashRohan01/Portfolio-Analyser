from datetime import date

import pytest

from app.calculations.schedule import describe, occurrence, occurrences


def dates(start, count, unit, until):
    return [
        day.isoformat() for _, day in occurrences(date.fromisoformat(start), count, unit, date.fromisoformat(until))
    ]


def test_every_2_weeks():
    assert dates("2024-01-05", 2, "WEEK", "2024-02-16") == ["2024-01-05", "2024-01-19", "2024-02-02", "2024-02-16"]


def test_every_day_and_every_3_days():
    assert dates("2024-02-28", 1, "DAY", "2024-03-01") == ["2024-02-28", "2024-02-29", "2024-03-01"]
    assert dates("2024-01-01", 3, "DAY", "2024-01-08") == ["2024-01-01", "2024-01-04", "2024-01-07"]


def test_the_31st_returns_after_shorter_months():
    assert dates("2024-01-31", 1, "MONTH", "2024-05-31") == [
        "2024-01-31",
        "2024-02-29",
        "2024-03-31",
        "2024-04-30",
        "2024-05-31",
    ]


def test_29_february_every_year():
    assert dates("2024-02-29", 1, "YEAR", "2028-12-31")[-2:] == ["2027-02-28", "2028-02-29"]


def test_every_2_months_across_a_year_end():
    assert dates("2023-11-15", 2, "MONTH", "2024-03-15") == ["2023-11-15", "2024-01-15", "2024-03-15"]


def test_a_period_that_ends_before_it_starts_has_no_dates():
    assert dates("2024-01-31", 1, "MONTH", "2024-01-30") == []


def test_continuing_from_a_later_index():
    assert occurrences(date(2024, 1, 1), 1, "MONTH", date(2024, 4, 1), 2) == [
        (2, date(2024, 3, 1)),
        (3, date(2024, 4, 1)),
    ]


def test_wording():
    assert [describe(1, "DAY"), describe(2, "WEEK"), describe(1, "MONTH")] == [
        "Every day",
        "Every 2 weeks",
        "Every month",
    ]


def test_unknown_unit():
    with pytest.raises(ValueError):
        occurrence(date(2024, 1, 1), 1, "FORTNIGHT", 1)

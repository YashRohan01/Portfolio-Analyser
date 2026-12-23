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


def on_weekday(start, repeat_on, until, count=1):
    pairs = occurrences(date.fromisoformat(start), count, "MONTH", date.fromisoformat(until), repeat_on=repeat_on)
    return [day.isoformat() for _, day in pairs]


def test_every_fourth_friday():
    days = on_weekday("2024-01-26", "SAME_WEEKDAY", "2024-05-31")
    assert days == ["2024-01-26", "2024-02-23", "2024-03-22", "2024-04-26", "2024-05-24"]


def test_every_last_friday_differs_from_the_fourth():
    days = on_weekday("2024-01-26", "LAST_WEEKDAY", "2024-05-31")
    assert days == ["2024-01-26", "2024-02-23", "2024-03-29", "2024-04-26", "2024-05-31"]


def test_a_fifth_weekday_becomes_the_last_one():
    assert on_weekday("2024-01-31", "SAME_WEEKDAY", "2024-03-31") == ["2024-01-31", "2024-02-28", "2024-03-27"]


def test_first_weekday_every_two_months_over_a_new_year():
    assert on_weekday("2023-11-06", "SAME_WEEKDAY", "2024-03-31", count=2) == ["2023-11-06", "2024-01-01", "2024-03-04"]


def test_weekday_rules_in_words():
    friday = date(2024, 1, 26)
    assert describe(1, "MONTH", friday, "SAME_WEEKDAY") == "Every month on the fourth Friday"
    assert describe(2, "MONTH", friday, "LAST_WEEKDAY") == "Every 2 months on the last Friday"
    assert describe(1, "MONTH", friday) == "Every month"
    assert describe(1, "WEEK", friday) == "Every week on Friday"

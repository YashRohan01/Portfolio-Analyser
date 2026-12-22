"""Interest on bank deposits: quarters, actual days, leap years, rounding and the user's own figures."""

from datetime import date, timedelta

import pytest

from app.calculations.bank_deposits import BankDeposit, Stated, monthly, years_between
from app.calculations.deposits import Closing, balance
from tests.helpers import D

LAKH = D(100000)


def deposit(start, maturity, rate="7", amount=LAKH, **more):
    return BankDeposit([(start, D(amount))], D(rate) / 100, start, maturity, **more)


def recurring(start, maturity, amount=5000, **more):
    return BankDeposit(monthly(D(amount), start, maturity), D("0.07"), start, maturity, **more)


# ---------- Quarter by quarter ----------


def test_each_quarter_earns_for_its_actual_days_and_is_added():
    fd = deposit(date(2025, 1, 1), date(2026, 1, 1))
    assert [(step.end - step.begin).days for step in fd.steps] == [90, 91, 92, 92]
    expected = LAKH
    for step, days in zip(fd.steps, (90, 91, 92, 92), strict=True):
        assert step.opening + step.added == expected
        assert step.interest == round(expected * D("0.07") * days / 365)
        expected = step.closing
    assert fd.maturity_value == expected


def test_the_days_after_the_last_quarter_earn_simple_interest_on_the_balance():
    fd = deposit(date(2025, 1, 1), date(2025, 8, 20))
    second = fd.steps[1].closing
    assert (fd.steps[-1].begin, fd.steps[-1].end) == (date(2025, 7, 1), date(2025, 8, 20))
    assert fd.maturity_value == second + round(second * D("0.07") * 50 / 365)


def test_a_deposit_shorter_than_a_quarter_is_simple():
    fd = deposit(date(2025, 1, 1), date(2025, 2, 15))
    assert fd.maturity_value == pytest.approx(LAKH * (1 + D("0.07") * 45 / 365))


def test_month_ends_do_not_drift():
    fd = deposit(date(2025, 8, 31), date(2026, 8, 31))
    assert [step.end for step in fd.steps] == [
        date(2025, 11, 30),
        date(2026, 2, 28),
        date(2026, 5, 31),
        date(2026, 8, 31),
    ]


def test_other_compounding_and_none():
    assert len(deposit(date(2025, 1, 1), date(2026, 1, 1), compounding=12).steps) == 12
    simple = deposit(date(2025, 1, 1), date(2026, 1, 1), compounding=0)
    assert simple.maturity_value == LAKH * D("1.07")


# ---------- Days in a year ----------


def test_leap_years_have_366_days():
    assert years_between(date(2024, 1, 1), date(2025, 1, 1)) == 1
    assert years_between(date(2025, 1, 1), date(2026, 1, 1)) == 1
    assert years_between(date(2024, 1, 1), date(2024, 1, 11)) == D(10) / 366


def test_a_quarter_over_new_year_counts_each_side_by_its_own_year():
    part = years_between(date(2023, 12, 1), date(2024, 3, 1))
    assert part == pytest.approx(D(31) / 365 + D(60) / 366)


def test_stays_close_to_the_textbook_formula():
    fd = deposit(date(2023, 1, 1), date(2025, 1, 1))
    assert fd.maturity_value == pytest.approx(LAKH * D("1.0175") ** 8, abs=10)


# ---------- Between the quarters ----------


@pytest.mark.parametrize(
    "made",
    [
        deposit(date(2023, 8, 31), date(2025, 3, 10)),
        deposit(date(2023, 8, 31), date(2025, 3, 10)),
        recurring(date(2023, 1, 31), date(2025, 1, 31)),
    ],
    ids=["exact", "rounded", "recurring"],
)
def test_the_value_never_falls_and_stops_at_maturity(made):
    days = [made.start + timedelta(days=count) for count in range((made.maturity - made.start).days + 1)]
    values = [made.value_on(day) for day in days]
    assert all(after >= before for before, after in zip(values, values[1:], strict=False))
    assert values[-1] == made.maturity_value == made.value_on(date(2030, 1, 1))
    assert made.value_on(made.start - timedelta(days=1)) == 0


# ---------- Paid out interest ----------


def test_quarterly_payouts_follow_the_days():
    fd = deposit(date(2025, 1, 1), date(2025, 8, 20), payout=4)
    paid = fd.payouts(date(2030, 1, 1))
    assert [item.amount for item in paid] == [round(LAKH * D("0.07") * days / 365) for days in (90, 91, 50)]
    assert (fd.maturity_value, fd.next_payout(date(2025, 4, 1)).on) == (LAKH, date(2025, 7, 1))


def test_monthly_payouts_are_discounted():
    january = deposit(date(2025, 1, 1), date(2026, 1, 1), payout=12).payouts(date(2025, 2, 1))[0].amount
    assert D(585) < january < LAKH * D("0.07") * 31 / 365


# ---------- Every month ----------


def test_instalments_earn_from_the_day_they_are_paid():
    rd = recurring(date(2025, 1, 1), date(2026, 1, 1))
    assert len(rd.cash_in) == 12
    first = round(5000 * D("0.07") * (90 + 59 + 31) / 365)
    assert rd.steps[0].interest == first
    assert rd.value_on(date(2025, 4, 1)) == pytest.approx(20000 + first)  # with the fourth instalment
    assert rd.next_instalment(date(2025, 4, 1)) == date(2025, 5, 1)


def test_closing_stops_instalments_and_value():
    rd = recurring(date(2025, 1, 1), date(2026, 1, 1), closing=Closing(date(2025, 6, 15), D(30500)))
    after = balance(rd, date(2025, 7, 1))
    assert (len(rd.cash_in), after.value, after.realised) == (6, 0, 500)


# ---------- The user's own figures ----------


def test_a_maturity_amount_from_the_receipt_is_reached_step_by_step():
    plain = deposit(date(2025, 1, 1), date(2026, 1, 1))
    own = deposit(date(2025, 1, 1), date(2026, 1, 1), stated=Stated(maturity=D(108000)))
    day = date(2025, 6, 20)
    assert own.maturity_value == 108000
    share = (plain.worth(day) - LAKH) / (plain.maturity_value - LAKH)
    assert own.worth(day) == pytest.approx(LAKH + 8000 * share)
    assert own.worth(date(2025, 1, 1)) == LAKH


def test_an_amount_so_far_moves_everything_after_it():
    day = date(2025, 6, 20)
    plain = deposit(date(2025, 1, 1), date(2026, 1, 1))
    own = deposit(date(2025, 1, 1), date(2026, 1, 1), stated=Stated(current=(day, D(104000))))
    assert own.worth(day) == 104000
    grown = plain.maturity_value - plain.worth(day)
    assert own.maturity_value == pytest.approx(104000 + grown * 104000 / plain.worth(day))


def test_both_figures_together():
    stated = Stated(current=(date(2025, 6, 20), D(104000)), maturity=D(107500))
    own = deposit(date(2025, 1, 1), date(2026, 1, 1), stated=stated)
    assert (own.worth(date(2025, 6, 20)), own.maturity_value) == (104000, 107500)
    assert 104000 < own.worth(date(2025, 9, 1)) < 107500


def test_own_figures_with_instalments_and_without_interest():
    rd = recurring(date(2025, 1, 1), date(2026, 1, 1), stated=Stated(maturity=D(62500)))
    assert rd.maturity_value == 62500
    assert 30000 < rd.worth(date(2025, 6, 15)) < 31000
    free = deposit(date(2025, 1, 1), date(2026, 1, 1), rate="0", stated=Stated(maturity=D(100365)))
    assert free.worth(date(2025, 1, 11)) == 100010

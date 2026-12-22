from datetime import date, timedelta

import pytest

from app.calculations.price_series import PriceSeries
from app.calculations.returns import xirr, yearly_return
from app.calculations.sampling import sample_dates
from tests.helpers import D

# ---------- Yearly return ----------


def test_one_year_of_growth():
    assert xirr([(date(2023, 1, 1), -100), (date(2024, 1, 1), 110)]) == pytest.approx(0.10)


def test_the_example_in_excels_xirr_documentation():
    flows = [
        (date(2008, 1, 1), -10000),
        (date(2008, 3, 1), 2750),
        (date(2008, 10, 30), 4250),
        (date(2009, 2, 15), 3250),
        (date(2009, 4, 1), 2750),
    ]
    assert xirr(flows) == pytest.approx(0.373362535, abs=1e-6)


def test_a_loss_and_a_large_gain():
    assert xirr([(date(2023, 1, 1), -100), (date(2024, 1, 1), 40)]) == pytest.approx(-0.6)
    assert xirr([(date(2023, 1, 1), -100), (date(2024, 1, 1), 5000)]) == pytest.approx(49)


def test_order_of_flows_does_not_matter():
    flows = [(date(2024, 1, 1), 110), (date(2023, 1, 1), -100)]
    assert xirr(flows) == xirr(flows[::-1])


@pytest.mark.parametrize(
    "flows",
    [
        [],
        [(date(2023, 1, 1), -100)],
        [(date(2023, 1, 1), -100), (date(2024, 1, 1), 0)],
        [(date(2023, 1, 1), -100), (date(2023, 1, 8), 102)],
    ],
    ids=["empty", "nothing back", "worth nothing", "a week"],
)
def test_no_yearly_return_when_it_would_mean_nothing(flows):
    assert xirr(flows) is None


def test_yearly_return_of_one_purchase():
    assert yearly_return(100, 121, 730) == pytest.approx(0.10)
    assert yearly_return(100, 121, 5) is None
    assert yearly_return(0, 121, 730) is None


# ---------- Price lookup ----------

FRIDAY, MONDAY = date(2024, 1, 5), date(2024, 1, 8)
SERIES = PriceSeries([(MONDAY, D(11)), (FRIDAY, D(10))])


def test_weekend_purchase_gets_the_next_price_but_is_worth_the_last_one():
    saturday = FRIDAY + timedelta(days=1)
    assert SERIES.on_or_after(saturday) == (MONDAY, 11)
    assert SERIES.on_or_before(saturday) == (FRIDAY, 10)


def test_lookups_outside_the_history():
    assert SERIES.on_or_after(MONDAY + timedelta(days=1)) is None
    assert SERIES.on_or_before(FRIDAY - timedelta(days=1)) is None
    assert not PriceSeries([])
    assert PriceSeries([]).last_date is None


def test_added_points_never_replace_known_prices():
    merged = SERIES.with_points([(FRIDAY, D(99)), (date(2024, 1, 9), D(12))])
    assert merged.prices == [10, 11, 12]


# ---------- Graph dates ----------


def test_sampled_dates_keep_both_ends_and_required_days():
    start, end, wanted = date(2015, 1, 1), date(2024, 1, 31), date(2020, 2, 29)
    days = sample_dates(start, end, 100, include={wanted, date(1999, 1, 1)})
    assert (days[0], days[-1]) == (start, end)
    assert wanted in days
    assert len(days) <= 103


def test_sampled_dates_of_a_single_day_and_a_backwards_range():
    assert sample_dates(FRIDAY, FRIDAY) == [FRIDAY]
    assert sample_dates(MONDAY, FRIDAY) == []

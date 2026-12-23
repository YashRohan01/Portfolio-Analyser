"""At which time of the day a few orders fit, worked out by hand."""

from datetime import date, time
from decimal import Decimal

from app.calculations.order_time import Bar, Order, find

D = Decimal


def day(number: int, price: str, *middles: str) -> Order:
    """Bars of five minutes from 09:15 on, each reaching 0.05 above and below its middle."""
    bars = [
        Bar(time(9, 15 + 5 * place), D(middle), D(middle) - D("0.05"), D(middle) + D("0.05"))
        for place, middle in enumerate(middles)
    ]
    return Order(date(2024, 1, number), D(price), bars)


def test_the_only_time_that_fits_all():
    orders = [
        day(1, "101", "100", "101", "102", "101"),
        day(2, "201", "200", "201", "201", "205"),
        day(3, "51", "51", "51", "52", "53"),
    ]
    [window] = find(orders)
    assert (window.since, window.time, window.until) == (time(9, 20), time(9, 20), time(9, 25))


def test_the_closest_time_comes_first():
    orders = [day(number, "100.04", "100", "105", "100.04", "105") for number in (1, 2, 3)]
    assert [window.time for window in find(orders)] == [time(9, 25), time(9, 15)]


def test_five_minutes_earlier_or_later_still_count_if_nothing_fits_exactly():
    orders = [day(1, "101", "100", "101", "110", "110"), day(2, "101", "100", "110", "101", "110")]
    assert find(orders)[0].time in (time(9, 20), time(9, 25))
    assert find([orders[0], day(2, "101", "100", "110", "110", "110", "101")]) == []


def test_a_price_just_outside_is_rounding_and_further_is_not():
    assert find([day(1, "100.06", "100", "110")])
    assert find([day(1, "100.2", "100", "110")]) == []


def test_among_many_orders_one_in_five_may_be_off():
    right = [day(number, "101", "100", "101", "110") for number in range(1, 6)]
    wrong = day(9, "300", "100", "101", "110")
    assert find([*right[:4], wrong]) == []  # up to five, all have to fit
    [window] = find([*right, wrong])
    assert (window.time, window.fits) == (time(9, 20), 5)
    assert find([*right, wrong, wrong]) == []

"""What is held and sold, oldest units first, checked against numbers worked out by hand."""

from datetime import date

import pytest

from app.calculations.ledger import NotEnoughUnits, Trade, replay
from tests.helpers import D


def buy(id, on, units, amount):
    return Trade(id, "BUY", date.fromisoformat(on), D(units), D(amount))


def sell(id, on, units, amount):
    return Trade(id, "SELL", date.fromisoformat(on), D(units), D(amount))


# 10 units at 10, then 10 units at 20: average cost 15.
TWO_BUYS = [buy(1, "2019-01-01", 10, 100), buy(2, "2020-01-01", 10, 200)]


def test_nothing_held():
    ledger = replay([])
    assert (ledger.units, ledger.cost, ledger.average_cost, ledger.steps) == (0, 0, 0, [])


def test_buys_are_averaged():
    ledger = replay(TWO_BUYS)
    assert (ledger.units, ledger.cost, ledger.average_cost) == (20, 300, 15)


def test_a_sale_takes_out_what_the_oldest_units_cost_not_the_sale_amount():
    ledger = replay([*TWO_BUYS, sell(3, "2024-01-01", 4, 120)])  # 4 units at 30
    assert ledger.units == 16
    assert ledger.cost == 260  # 300 - 4 x 10
    assert ledger.realised == ledger.sales[0].gain == 80  # 120 - 4 x 10
    assert ledger.average_cost == D("16.25")  # 6 units at 10 and 10 at 20


def test_sale_shows_how_long_each_unit_was_held_and_what_it_earned():
    ledger = replay([*TWO_BUYS, sell(3, "2024-01-01", 4, 120)])
    [part] = ledger.sales[0].parts
    assert (part.lot_id, part.units, part.held_days) == (1, 4, 1826)  # five years
    assert (part.gain_per_unit, part.gain) == (20, 80)  # bought at 10, sold at 30


def test_a_large_sale_uses_the_oldest_lots_first():
    ledger = replay([*TWO_BUYS, sell(3, "2024-01-01", 15, 450)])
    first, second = ledger.sales[0].parts
    assert (first.lot_id, first.units, first.gain) == (1, 10, 200)
    assert (second.lot_id, second.units, second.gain) == (2, 5, 50)
    [left] = ledger.open_lots
    assert (left.trade_id, left.units_left, left.units_bought) == (2, 5, 10)


def test_selling_everything_leaves_no_cost_behind():
    thirds = [buy(1, "2020-01-01", "3.333333", 100), buy(2, "2020-02-01", "7.777777", 200)]
    ledger = replay([*thirds, sell(3, "2021-01-01", "11.111110", 500)])
    assert (ledger.units, ledger.cost, ledger.realised) == (0, 0, 200)
    assert ledger.open_lots == []


def test_the_parts_of_all_sales_add_up_to_what_was_realised():
    ledger = replay([*TWO_BUYS, sell(3, "2022-01-01", 5, 100), sell(4, "2023-01-01", 15, 600)])
    lots = sum(part.gain for sale in ledger.sales for part in sale.parts)
    assert float(lots) == pytest.approx(float(ledger.realised)) == pytest.approx(400)


def test_buying_again_after_selling_out_starts_a_fresh_average():
    ledger = replay([buy(1, "2020-01-01", 10, 100), sell(2, "2021-01-01", 10, 150), buy(3, "2022-01-01", 5, 100)])
    assert (ledger.average_cost, ledger.realised) == (20, 50)


def test_order_of_entry_does_not_matter_and_same_day_buys_count_first():
    ledger = replay([sell(1, "2020-01-01", 5, 60), buy(2, "2020-01-01", 5, 50)])
    assert (ledger.units, ledger.realised) == (0, 10)


def test_selling_more_than_held_on_that_date_is_refused_even_if_bought_later():
    with pytest.raises(NotEnoughUnits) as error:
        replay([buy(1, "2020-01-01", 5, 50), sell(2, "2020-06-01", 6, 60), buy(3, "2020-07-01", 5, 50)])
    assert (error.value.held, error.value.wanted) == (5, 6)


def test_rounding_after_a_merger_of_shares_does_not_block_selling_everything():
    third = D(1) / D(3)
    bought = [Trade(n, "BUY", date(2024, 1, n), third, D(100)) for n in (1, 2, 3)]
    ledger = replay([*bought, Trade(4, "SELL", date(2024, 1, 4), D("1.0000000001"), D(330))])
    assert (ledger.units, ledger.cost, ledger.open_lots) == (0, 0, [])
    assert ledger.realised == 30

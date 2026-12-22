"""Interest on deposits and accounts, checked against figures that banks and the post office publish."""

from datetime import date
from decimal import Decimal

import pytest

from app.calculations import accounts
from app.calculations.accounts import Movement, replay_account
from app.calculations.deposits import Closing, FixedDeposit, RecurringDeposit, balance
from app.calculations.ledger import NotEnoughUnits, Trade, replay
from app.calculations.price_series import PriceSeries
from app.calculations.rates import RateHistory
from app.calculations.unit_prices import EstimatedPrices, coupon_dates, coupons
from tests.helpers import D


def flat(rate):
    return RateHistory([(date(2000, 1, 1), D(rate))])


def rupees(value):
    return round(value, 2)


def deposit(principal=100000, rate="7", start=date(2023, 1, 1), end=date(2024, 1, 1), **more):
    return FixedDeposit(D(principal), flat(rate), start, end, **more)


# ---------- One amount ----------


@pytest.mark.parametrize(
    ("compounding", "expected"),
    [(0, "107000.00"), (1, "107000.00"), (2, "107122.50"), (4, "107185.90"), (12, "107229.01")],
)
def test_one_year_of_each_compounding(compounding, expected):
    assert rupees(deposit(compounding=compounding).maturity_value) == D(expected)


def test_published_maturity_of_nsc():
    nsc = deposit(10000, "7.7", date(2024, 1, 1), date(2029, 1, 1), compounding=1)
    assert round(nsc.maturity_value) == 14490


def test_kvp_pays_exactly_double_and_never_more():
    kvp = deposit(50000, "7.5", date(2024, 1, 1), date(2033, 8, 1), compounding=1, multiple=D(2))
    assert kvp.maturity_value == 100000
    assert kvp.worth(date(2033, 7, 31)) <= 100000


def test_days_after_the_last_whole_quarter_earn_simple_interest():
    half = deposit(end=date(2023, 4, 11))  # one quarter and 10 days
    assert half.maturity_value == D(100000) * D("1.0175") * (1 + D("0.07") * 10 / 365)


def test_value_grows_every_day_and_stops_at_maturity():
    fd = deposit()
    assert fd.value_on(date(2022, 12, 31)) == 0
    assert fd.value_on(date(2023, 1, 1)) == 100000
    values = [fd.value_on(date(2023, month, 15)) for month in range(1, 13)]
    assert values == sorted(set(values))
    assert fd.value_on(date(2030, 1, 1)) == fd.maturity_value


def test_post_office_time_deposit_pays_yearly_interest_compounded_quarterly():
    paid = deposit(10000, "7.5", end=date(2028, 1, 1), compounding=4, payout=1).payouts(date(2030, 1, 1))
    assert [item.on.year for item in paid] == [2024, 2025, 2026, 2027, 2028]
    assert {round(item.amount) for item in paid} == {771}


def test_monthly_payouts_of_a_bank_are_a_little_lower_than_simple_interest():
    bank = deposit(payout=12).payouts(date(2023, 2, 1))[0].amount
    simple = deposit(payout=12, compounding=0).payouts(date(2023, 2, 1))[0].amount
    assert rupees(simple) == D("583.33")
    assert rupees(bank) == D("579.96")


def test_a_payout_deposit_is_worth_its_principal_plus_interest_since_the_last_payout():
    fd = deposit(payout=4, compounding=0)
    assert fd.value_on(date(2023, 4, 1)) == 100000
    assert fd.value_on(date(2023, 5, 1)) == 100000 + D(1750) * 30 / 91
    assert fd.maturity_value == 100000
    assert fd.next_payout(date(2023, 4, 1)).on == date(2023, 7, 1)
    assert fd.next_payout(date(2024, 1, 1)) is None


def test_the_last_payout_covers_only_the_days_left():
    paid = deposit(end=date(2023, 5, 1), payout=4, compounding=0).payouts(date(2023, 12, 31))
    assert [item.on for item in paid] == [date(2023, 4, 1), date(2023, 5, 1)]
    assert paid[1].amount == D(100000) * D("0.07") * 30 / 365


def test_senior_citizens_scheme_pays_on_calendar_quarters():
    scss = deposit(100000, "8.2", date(2024, 2, 10), date(2029, 2, 10), compounding=0, payout=4, calendar=True)
    paid = scss.payouts(date(2024, 12, 31))
    assert [item.on for item in paid] == [date(2024, 4, 1), date(2024, 7, 1), date(2024, 10, 1)]
    assert rupees(paid[0].amount) == D("1145.75")  # 51 days
    assert paid[1].amount == 2050


def test_floating_rate_bond_uses_the_rate_of_each_half_year():
    rates = RateHistory([(date(2022, 7, 1), D("7.15")), (date(2023, 1, 1), D("7.35")), (date(2023, 7, 1), D("8.05"))])
    bond = FixedDeposit(D(100000), rates, date(2022, 7, 1), date(2029, 7, 1), 0, 2, True)
    assert [item.amount for item in bond.payouts(date(2024, 1, 1))] == [3575, 3675, 4025]


def test_closing_early_records_what_came_back():
    fd = deposit(closing=Closing(date(2023, 7, 1), D(102000)))
    assert balance(fd, date(2023, 6, 30)).value > 100000
    after = balance(fd, date(2023, 7, 1))
    assert (after.invested, after.value, after.realised) == (0, 0, 2000)


def test_no_payouts_after_closing():
    fd = deposit(payout=12, closing=Closing(date(2023, 3, 15), D(100000)))
    assert len(fd.payouts(date(2024, 1, 1))) == 2


# ---------- Every month ----------


def recurring(amount=100, rate="6.7", start=date(2024, 1, 1), end=date(2029, 1, 1), **more):
    return RecurringDeposit(D(amount), flat(rate), start, end, **more)


def test_published_maturity_of_the_post_office_rd():
    rd = recurring()
    assert len(rd.dates) == 60
    assert rupees(rd.maturity_value) == D("7136.58")


def test_rd_counts_only_the_instalments_paid_so_far():
    rd = recurring(1000, start=date(2024, 1, 31), end=date(2025, 1, 31))
    assert rd.dates[:3] == [date(2024, 1, 31), date(2024, 2, 29), date(2024, 3, 31)]
    now = balance(rd, date(2024, 3, 10))
    assert now.invested == 2000
    assert 2000 < now.value < 2020
    assert rd.next_instalment(date(2024, 3, 10)) == date(2024, 3, 31)
    assert rd.next_instalment(date(2024, 12, 31)) is None


def test_rd_with_simple_interest_and_with_none():
    # 12 instalments that earn for 12, 11 ... 1 months: 78 months of interest
    simple = recurring(1000, "12", end=date(2025, 1, 1), compounding=0)
    assert simple.maturity_value == 12000 + 78 * 10
    assert recurring(1000, "0", end=date(2025, 1, 1)).maturity_value == 12000


def test_closing_an_rd_stops_its_instalments():
    rd = recurring(1000, closing=Closing(date(2024, 4, 1), D(3030)))
    after = balance(rd, date(2024, 12, 31))
    assert (after.value, after.realised) == (0, 30)


# ---------- Accounts ----------


def put(day, amount, kind="DEPOSIT"):
    return Movement(day, kind, D(amount))


def test_published_ppf_maturity():
    """₹1.5 lakh every April for 15 years at 7.1% is the example every PPF calculator shows."""
    yearly = [put(date(year, 4, 5), 150000) for year in range(2010, 2025)]
    account = replay_account(yearly, date(2025, 3, 31), flat("7.1"), accounts.FROM_FIFTH)
    assert round(account.value) == 4068209
    assert account.invested == 15 * 150000
    assert len(account.credited) == 15


@pytest.mark.parametrize(("day", "months"), [(5, 1), (6, 0)])
def test_ppf_money_must_arrive_by_the_fifth(day, months):
    account = replay_account([put(date(2023, 6, day), 12000)], date(2023, 6, 30), flat("12"), accounts.FROM_FIFTH)
    assert account.waiting == 120 * months


def test_ppf_counts_the_lowest_balance_after_the_fifth():
    moves = [put(date(2023, 6, 1), 12000), put(date(2023, 6, 20), 6000, "WITHDRAW"), put(date(2023, 6, 25), 6000)]
    account = replay_account(moves, date(2023, 6, 30), flat("12"), accounts.FROM_FIFTH)
    assert account.waiting == 60


def test_epf_contributions_earn_from_the_next_month():
    moves = [put(date(2023, 4, 1), 1200), put(date(2023, 5, 1), 1200)]
    account = replay_account(moves, date(2023, 5, 31), flat("10"), accounts.OPENING)
    assert account.waiting == 10
    taken = [put(date(2023, 4, 1), 2400), put(date(2023, 5, 10), 1200, "WITHDRAW")]
    assert replay_account(taken, date(2023, 5, 31), flat("10"), accounts.OPENING).waiting == 10


def test_epf_interest_is_added_in_march_and_then_earns_too():
    account = replay_account([put(date(2023, 3, 31), 12000)], date(2024, 4, 30), flat("10"), accounts.OPENING)
    assert account.credited == [(date(2024, 3, 31), 1200)]
    assert account.balance == 13200
    assert account.waiting == 110


def test_savings_interest_is_daily_and_added_every_quarter():
    moves = [put(date(2023, 4, 1), 36500), put(date(2023, 4, 16), 36500)]
    account = replay_account(moves, date(2023, 6, 30), flat("4"), accounts.DAILY, credit_months=(3, 6, 9, 12))
    # Rs 4 a day for 15 days, then Rs 8 a day for 76 days
    assert account.credited == [(date(2023, 6, 30), 668)]


def test_a_rate_change_applies_from_its_month():
    rates = RateHistory([(date(2023, 1, 1), D(6)), (date(2023, 5, 1), D(12))])
    account = replay_account([put(date(2023, 4, 1), 1200)], date(2023, 5, 31), rates, accounts.FROM_FIFTH)
    assert account.waiting == 6 + 12
    assert rates.on(date(2020, 1, 1)) == D("0.06")
    assert RateHistory([]).on(date(2020, 1, 1)) == 0


def test_withdrawing_half_takes_half_the_cost():
    moves = [put(date(2023, 1, 1), 1000), put(date(2023, 2, 1), 3000, "VALUE"), put(date(2023, 3, 1), 1500, "WITHDRAW")]
    account = replay_account(moves, date(2023, 12, 31))
    assert (account.invested, account.value, account.realised) == (500, 1500, 1000)
    assert account.on(date(2023, 1, 15)) == (1000, 1000)
    assert account.on(date(2023, 2, 15)) == (1000, 3000)
    assert account.on(date(2022, 1, 1)) == (0, 0)


def test_withdrawing_everything_includes_interest_not_yet_added():
    moves = [put(date(2023, 4, 1), 12000), put(date(2023, 6, 1), 12240, "WITHDRAW")]
    account = replay_account(moves, date(2023, 12, 31), flat("12"), accounts.FROM_FIFTH)
    assert (account.value, account.invested, account.realised) == (0, 0, 240)


def test_withdrawing_too_much_is_refused():
    with pytest.raises(NotEnoughUnits):
        replay_account([put(date(2023, 1, 1), 100), put(date(2023, 1, 2), 200, "WITHDRAW")], date(2023, 2, 1))


def test_a_closed_account_is_worth_nothing_and_earns_nothing():
    account = replay_account(
        [put(date(2023, 4, 1), 12000)], date(2024, 4, 30), flat("12"), accounts.FROM_FIFTH,
        closed_on=date(2023, 6, 15), closed_for=D(12240),
    )  # fmt: skip
    assert (account.value, account.realised, account.credited) == (0, 240, [])
    assert account.on(date(2023, 6, 14))[1] == 12240


def test_an_account_without_money():
    assert replay_account([], date(2024, 1, 1)).value == 0


# ---------- Prices between the known ones ----------


def test_metal_price_moves_with_the_world_price():
    world = PriceSeries([(date(2023, 1, 2), D(100)), (date(2023, 6, 1), D(110)), (date(2023, 7, 1), D(121))])
    prices = EstimatedPrices([(date(2023, 1, 5), D(5500)), (date(2023, 6, 15), D(6000))], world)
    assert prices.on_or_before(date(2023, 1, 1)) is None
    assert prices.on_or_before(date(2023, 2, 1)) == (date(2023, 1, 5), 5500)  # nothing newer from the world
    assert prices.on_or_before(date(2023, 6, 1)) == (date(2023, 6, 1), 6050)
    assert prices.on_or_before(date(2023, 7, 2)) == (date(2023, 7, 1), 6600)  # from the user's newer price


def test_metal_price_stays_without_a_world_price():
    prices = EstimatedPrices([(date(2023, 1, 5), D(5500))], PriceSeries([]))
    assert prices.on_or_before(date(2024, 1, 1)) == (date(2023, 1, 5), 5500)
    late = EstimatedPrices([(date(2023, 1, 5), D(5500))], PriceSeries([(date(2023, 9, 1), D(1))]))
    assert late.on_or_before(date(2024, 1, 1))[1] == 5500


def test_bond_price_moves_to_its_face_value():
    prices = EstimatedPrices([(date(2023, 1, 1), D(90))], redemption=(date(2023, 1, 11), D(100)))
    assert prices.on_or_before(date(2023, 1, 6))[1] == 95
    assert prices.on_or_before(date(2024, 1, 1)) == (date(2023, 1, 11), 100)


def test_coupons_follow_the_units_held_before_each_date():
    ledger = replay(
        [
            Trade(1, "BUY", date(2023, 1, 1), D(10), D(10000)),
            Trade(2, "SELL", date(2023, 9, 30), D(4), D(4000)),
            Trade(3, "SELL", date(2024, 1, 5), D(6), D(6000)),
        ]
    )
    paid = coupons(ledger, D(1000), flat("8"), 2, date(2028, 9, 30), date(2024, 12, 31))
    assert paid == [(date(2023, 3, 30), 400), (date(2023, 9, 30), 400)]
    assert coupon_dates(date(2028, 9, 30), 0, date(2023, 1, 1), date(2024, 1, 1)) == []
    assert coupons(replay([]), D(1000), flat("8"), 2, date(2028, 9, 30), date(2024, 12, 31)) == []


def test_exact_decimals_only():
    assert isinstance(deposit().maturity_value, Decimal)

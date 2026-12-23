"""What the dashboard shows: several accounts together, and the payments that are coming up."""

from tests.test_wealth import add_investment, add_loan, add_sip, fund  # noqa: F401


def trend(api, **params) -> dict:
    response = api.get("/accounts/trend", params=params)
    assert response.status_code == 200, response.text
    return response.json()


def planned(api, **params) -> dict:
    response = api.get("/accounts/planned", params=params)
    assert response.status_code == 200, response.text
    return response.json()


def test_balances_of_chosen_accounts_add_up(api, add_account, add_entry):
    first, second, third = add_account(), add_account("SBI", "5000"), add_account("Cash", "300", type="CASH")
    add_entry(first, "1000", entry_date="2024-01-20")
    add_entry(second, "250", entry_date="2024-01-25")
    both = trend(api, account_id=[first["id"], second["id"]], since="2024-01-10")
    assert (both["before"], both["now"], both["change"], both["added"]) == ("15000.00", "13750.00", "-1250.00", "0.00")
    assert (both["points"][0], both["points"][-1]) == (
        {"date": "2024-01-10", "balance": 15000},
        {"date": "2024-01-31", "balance": 13750},
    )
    assert trend(api)["now"] == "14050.00"
    assert trend(api, account_id=third["id"])["now"] == "300.00"


def test_what_comes_in_and_goes_out_on_one_day_cancels_out(api, add_account, add_entry):
    account = add_account()
    add_entry(account, "40000", kind="INCOME", entry_date="2024-01-20")
    add_entry(account, "40000", entry_date="2024-01-20")
    add_entry(account, "500", entry_date="2024-01-22")
    points = {point["date"]: point["balance"] for point in trend(api, since="2024-01-18")["points"]}
    assert [points[f"2024-01-{day}"] for day in (18, 19, 20, 21, 22, 23)] == [10000, 10000, 10000, 10000, 9500, 9500]


def test_a_year_has_the_end_of_every_day(api, add_account, add_entry):
    account = add_account(opened_on="2022-06-01")
    add_entry(account, "700", entry_date="2023-05-16")
    for points in (
        trend(api, since="2023-01-31")["points"],
        api.get(f"/accounts/{account['id']}/history", params={"since": "2023-01-31"}).json(),
    ):
        assert len(points) == 366
        balances = {point["date"]: point["balance"] for point in points}
        assert (balances["2023-05-15"], balances["2023-05-16"], balances["2024-01-31"]) == (10000, 9300, 9300)


def test_a_transfer_between_chosen_accounts_changes_nothing(api, add_account, add_entry):
    first, second = add_account(), add_account("SBI", "5000")
    add_entry(first, "4000", kind="TRANSFER", to_account_id=second["id"])
    assert trend(api, since="2024-01-10")["change"] == "0.00"


def test_an_account_that_starts_later_is_not_income(api, add_account):
    add_account()
    add_account("New", "90000", opened_on="2024-01-28")
    found = trend(api, since="2024-01-10")
    assert (found["now"], found["added"], found["change"]) == ("100000.00", "90000.00", "0.00")


def test_a_trend_without_accounts_or_of_someone_else(api, add_account, other_api):
    assert trend(api) == {"points": [], "now": "0.00", "before": "0.00", "added": "0.00", "change": "0.00"}
    theirs = add_account(client=other_api)
    assert api.get("/accounts/trend", params={"account_id": theirs["id"]}).status_code == 404
    assert api.get("/accounts/planned", params={"account_id": theirs["id"]}).status_code == 404


def test_planned_payments_show_the_next_of_each(api, add_account, add_sip):  # noqa: F811
    hdfc = add_account()
    card = add_account("Card", "2000", type="CREDIT_CARD", due_day=12)
    add_account("Paid card", "0", type="CREDIT_CARD", due_day=3)
    add_sip(hdfc, days=("2024-02-05", "2024-03-05"))
    add_loan(api, emi="8000", emi_day=3, account_id=hdfc["id"])
    rd = {
        "institution": "SBI",
        "amount": "1500",
        "start_date": "2023-12-20",
        "maturity_date": "2025-01-20",
        "rate": "6",
        "compounding": "4",
    }
    add_investment(api, None, "BANK_RD", rd)
    found = planned(api)
    assert [(item["kind"], item["on"], item["amount"], item["account_name"]) for item in found["items"]] == [
        ("EMI", "2024-02-03", "8000.00", "HDFC"),
        ("SIP", "2024-02-05", "1000.00", "HDFC"),
        ("CARD_BILL", "2024-02-12", "2000.00", "Card"),
        ("INSTALMENT", "2024-02-20", "1500.00", None),
    ]
    assert (found["total"], found["month"]) == (4, "12500.00")
    assert [item["kind"] for item in planned(api, account_id=card["id"])["items"]] == ["CARD_BILL"]
    assert len(planned(api, limit=1)["items"]) == 1

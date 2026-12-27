"""SIPs, purchases and sales told by voice, on Wednesday 31 January 2024. The fund has a NAV of 10 on every working day.

The AI's answers are written down here. To try sentences against the real models, run
scripts/try_voice.py --investments.
"""

import base64
import json
from datetime import date

import pytest
import responses
from pydantic import SecretStr
from sqlalchemy import func, select

from app.core.config import settings
from app.models import SIPS, StockTransactions, Transactions, VoiceRequests
from app.schemas.spoken_investments import HeardInvestment
from app.services import spoken_investments, voice_models
from app.services.rate_limiter import voice_throttle
from app.services.voice_checks import Situation, SpokenAccount
from scripts.try_voice import ACCOUNTS, as_written, differences, sentences
from tests.helpers import TODAY, D
from tests.test_sips import fund, plan  # noqa: F401
from tests.test_stocks import ACME, yahoo  # noqa: F401, F811
from tests.test_voice import CHAT, SPEECH, waits, wav  # noqa: F401

SIP = {
    "amount": 1000,
    "units": None,
    "every": 1,
    "interval": "MONTH",
    "first_date": "2023-01-10",
    "last_date": None,
    "purchases": None,
    "months": None,
}
WORDS = "SIP of 1000 in Alpha Fund on the 10th of every month since January 2023"


def heard(**found) -> HeardInvestment:
    empty = {"name": None, "kind": "FUND", "sip": None, "changes": [], "trades": [], "account": None, "others": None}
    return HeardInvestment(**{**empty, **found})


def altered(day, until=None, **more):
    nothing = {"skipped": None, "amount": None, "times": None, "moved_to": None}
    return {"from_date": day, "to_date": until or day, **nothing, **more}


def sold(day, **more):
    return {"kind": "SELL", "date": day, "amount": None, "units": None, "everything": None, **more}


def check(words=WORDS, **found):
    now = Situation("EXPENSE", [SpokenAccount(1, "HDFC", "SAVINGS", "HDFC Bank", None)], None, None, TODAY)
    return spoken_investments.check(heard(**found), words, now)


def noted(draft) -> dict[str, str]:
    return {item.field: item.text for item in draft.notes}


def tell(api, expected=200, seconds=1.0):
    voice_throttle.reset()
    response = api.post("/voice/investments", files={"file": ("speech.wav", wav(seconds), "audio/wav")})
    assert response.status_code == expected, response.text
    return response.json()


@pytest.fixture
def nvidia(network):
    """Answers for the two requests to NVIDIA."""

    def answer(words: str, **found) -> None:
        network.add(responses.POST, SPEECH, json={"text": words})
        message = {"role": "assistant", "content": json.dumps(found)}
        network.add(responses.POST, CHAT, json={"choices": [{"message": message}]})

    return answer


# ---------- What is made of the AI's answer ----------


def test_everything_that_was_said_is_kept():
    draft = check(
        "SIP of 1000 in Alpha Fund from HDFC on the 10th since January 2023 till June 2023. I skipped March and rather "
        "than on 10th April I put in 1.5x on the 5th of May. On 2nd January 2024 I sold 2,000 worth",
        name="Alpha Fund",
        sip={**SIP, "last_date": "2023-06-30"},
        changes=[
            altered("2023-03-01", "2023-03-31", skipped=True),
            altered("2023-04-10", times=1.5, moved_to="2023-05-05"),
        ],
        trades=[sold("2024-01-02", amount=2000)],
        account="HDFC",
    )
    assert draft.notes == []
    assert (draft.sip.amount, draft.sip.start_date, draft.sip.end_date) == (1000, date(2023, 1, 10), date(2023, 6, 30))
    skipped, moved = draft.changes
    assert skipped.skipped and skipped.to_date == date(2023, 3, 31)
    assert (moved.times, moved.moved_to, moved.skipped) == (D("1.5"), date(2023, 5, 5), False)
    assert (draft.trades[0].kind, draft.trades[0].amount, draft.account_id) == ("SELL", 2000, 1)


@pytest.mark.parametrize(
    ("said", "end", "count"),
    [
        ({"months": 60}, "2025-01-04", None),
        ({"purchases": 12}, None, 12),
        ({"last_date": "2023-05-31", "months": 3}, "2023-05-31", None),
        ({"last_date": "2019-01-01"}, None, None),  # before it began
        ({}, None, None),
    ],
)
def test_how_long_a_sip_ran(said, end, count):
    sip = check(name="Alpha", sip={**SIP, "first_date": "2020-01-05", **said}).sip
    assert (sip.end_date and sip.end_date.isoformat(), sip.installment_count) == (end, count)


def test_what_is_unclear_is_pointed_out_and_never_made_up():
    # No day was said, so every date of the answer is an invention
    draft = check(
        "SIP of 1000 in Alpha Fund and I sold 500",
        name="Beta",
        sip={**SIP, "amount": 1500},
        changes=[altered("2023-02-10", skipped=True)],
        trades=[sold("2023-05-05", amount=500)],
        others=True,
    )
    assert draft.name is None and draft.sip.start_date is None and draft.changes == draft.trades == []
    assert noted(draft).keys() == {"amount", "start_date", "changes", "trades", "kind"}


def test_a_month_without_a_day_is_pointed_out():
    assert (
        "No day of the month"
        in noted(check("SIP of 1000 in Alpha since January 2023", name="Alpha", sip=SIP))["start_date"]
    )
    assert check(name="Alpha", sip=SIP).notes == []


@pytest.mark.parametrize(
    "trade",
    [
        sold("2024-02-20", amount=500),
        sold("2023-02-20"),
        sold("soon", amount=5),
        sold("2023-02-20", amount=float("nan")),
    ],
)
def test_a_sale_that_cannot_be_right_is_left_out(trade):
    draft = check(f"{WORDS} sold 500", name="Alpha", trades=[trade])
    assert draft.trades == [] and "left out" in noted(draft)["trades"]


def test_all_of_it_can_be_sold():
    [sale] = check(name="Alpha", trades=[sold("2024-01-02", everything=True, amount=5)]).trades
    assert sale.everything and sale.amount is None


# ---------- From the recording to the draft ----------


def test_a_told_sip_with_a_sale(api, nvidia, network, db):
    nvidia(WORDS, **heard(name="Alpha Fund", sip=SIP, trades=[sold("2024-01-02", amount=1000)]).model_dump())
    draft = tell(api, seconds=60)  # longer than an expense may be
    assert draft["fund"]["scheme_code"] == 100 and draft["stock"] is None
    assert draft["sip"]["start_date"] == "2023-01-10" and draft["trades"][0]["kind"] == "SELL"
    record = db.scalar(select(VoiceRequests))
    assert record.status == "FILLED" and record.public_id == draft["request_id"] and not record.is_saved
    sent = json.loads(network.calls[-1].request.body)
    assert sent["max_tokens" if "max_tokens" in sent else "max_completion_tokens"] == 2000
    assert db.scalar(select(func.count(Transactions.id))) == 0


def test_too_long_a_recording_is_refused(api):
    assert "under 90 seconds" in tell(api, 422, seconds=95)["detail"]


@pytest.mark.parametrize(
    ("name", "code", "is_sure"),
    [
        ("Prime Midcap direct", 201, True),
        ("prime mid cap fund regular growth", 202, True),
        ("Prime Midcap", 201, False),
        ("Prime Midcab direct", 201, False),  # the closest one, to be checked
        ("Prime Emerging Midcab direct", 301, False),
        ("Nothing Like It", None, False),
    ],
)
def test_finding_the_fund(api, nvidia, make_fund, name, code, is_sure):
    make_fund(201, "Prime Mid Cap Fund - Direct Plan - Growth")
    make_fund(202, "Prime Mid Cap Fund - Regular Plan - Growth")
    make_fund(203, "Prime Mid Cap Fund - Direct Plan - IDCW")
    make_fund(301, "Prime Emerging Leaders Fund - Direct Plan - Growth")
    nvidia(f"SIP of 1000 in {name} on the 10th since January 2023", **heard(name=name, sip=SIP).model_dump())
    draft = tell(api)
    assert (draft["fund"] and draft["fund"]["scheme_code"]) == code
    assert ("name" not in {item["field"] for item in draft["notes"]}) == is_sure


def test_the_plan_that_somebody_has_comes_first(api, nvidia, make_fund):
    make_fund(201, "Alpha Fund - Direct Plan - Growth")
    make_fund(202, "Alpha Fund - Regular Plan - Growth")
    body = {"scheme_code": 202, "txn_type": "BUY", "txn_date": "2023-05-02", "amount": "100", "nav": "10"}
    assert api.post("/transactions", json=body).status_code == 201
    nvidia(WORDS, **heard(name="Alpha Fund growth", sip=SIP).model_dump())
    assert tell(api)["fund"]["scheme_code"] == 202


def test_a_stock_is_found_on_nse(api, nvidia, yahoo):  # noqa: F811
    nvidia(
        "Bought 10 shares of Acme on 1st March 2023",
        **heard(name="Acme", kind="STOCK", trades=[{**sold("2023-03-01", units=10), "kind": "BUY"}]).model_dump(),
    )
    draft = tell(api)
    assert (draft["kind"], draft["stock"], draft["fund"]) == ("STOCK", {"symbol": ACME, "name": "Acme Limited"}, None)


# ---------- Fitting it to the plan ----------


def fit(api, changes=(), trades=(), **more):
    body = {
        "plan": plan(start_date="2023-05-17", end_date=None, **more),
        "changes": list(changes),
        "trades": list(trades),
    }
    response = api.post("/sips/preview/told", json=body)
    assert response.status_code == 200, response.text
    return response.json()


def rows_of(answer) -> list[tuple]:
    return [
        (i["row"]["sequence"], i["row"]["date"], i["row"]["selected"], i["row"]["own_amount"])
        for i in answer["changed"]
    ]


def test_skipped_stretches_and_other_amounts(api):
    answer = fit(
        api,
        [
            {"from_date": "2023-06-01", "to_date": "2023-07-31", "skipped": True},
            {"from_date": "2023-08-16", "to_date": "2023-08-16", "amount": "700"},  # a day off
            {"from_date": "2023-09-17", "to_date": "2023-09-17", "times": "2"},
        ],
    )
    assert rows_of(answer) == [
        (1, "2023-06-17", False, None),
        (2, "2023-07-17", False, None),
        (3, "2023-08-17", True, "700"),
        (4, "2023-09-17", True, "2000.00"),
    ]
    assert answer["missed"] == []
    assert answer["changed"][0]["planned"]["selected"]


def test_a_purchase_on_another_day(api):
    """Rather than on the 17th, 1.5 times as much on the 5th."""
    answer = fit(
        api,
        [
            {"from_date": "2023-07-17", "to_date": "2023-07-17", "times": "1.5", "moved_to": "2023-08-05"},
            {"from_date": "2023-10-17", "to_date": "2023-10-17", "times": "1.5", "moved_to": "2023-12-05"},
            {"from_date": "2023-06-17", "to_date": "2023-06-17", "moved_to": "2023-05-17"},
        ],
    )
    assert rows_of(answer) == [
        (0, "2023-05-17", True, "2000"),  # two on one day become one
        (1, "2023-06-17", False, None),
        (2, "2023-08-05", True, "1500.00"),
        (5, "2023-10-17", False, None),  # past its neighbours, so it goes where it belongs
    ]
    assert answer["changed"][2]["row"]["nav_date"] == "2023-08-07"  # the Monday after that Saturday
    [added] = answer["added"]
    assert (added["date"], added["after"], added["own_amount"]) == ("2023-12-05", 6, "1500.00")


def test_single_purchases_and_sales_get_their_place(api):
    answer = fit(
        api,
        trades=[
            {"kind": "SELL", "date": "2024-01-20", "amount": "2200"},
            {"kind": "BUY", "date": "2023-08-01", "amount": "5000"},
            {"kind": "BUY", "date": "2023-05-17", "amount": "300"},
            {"kind": "BUY", "date": "2023-05-02", "units": "7"},
        ],
    )
    assert [(item["date"], item["after"]) for item in answer["sales"]] == [("2024-01-20", 8)]
    assert [(i["date"], i["after"], i["own_amount"], i["own_units"]) for i in answer["added"]] == [
        ("2023-08-01", 2, "5000", None),
        ("2023-05-02", -1, "70.00", "7"),
    ]
    assert rows_of(answer) == [(0, "2023-05-17", True, "1300")]


def test_what_does_not_fit_is_said(api):
    answer = fit(
        api,
        [
            {"from_date": "2023-05-01", "to_date": "2023-05-02", "skipped": True},
            {"from_date": "2024-05-17", "to_date": "2024-05-17", "skipped": True},
            {"from_date": "2023-06-01", "to_date": "2023-08-31", "moved_to": "2023-09-01"},
        ],
    )
    assert answer["changed"] == answer["added"] == []
    assert [text.split(" ", 6)[:3] for text in answer["missed"]] == [
        ["1", "May", "2023"],
        ["17", "May", "2024"],
        ["The", "purchase", "of"],
    ]


def test_a_quantity_can_be_multiplied(api):
    answer = fit(
        api, [{"from_date": "2023-06-17", "to_date": "2023-06-17", "times": "1.5"}], amount=None, quantity="10"
    )
    assert answer["changed"][0]["row"]["own_units"] == "15.000000"


# ---------- What it comes to ----------


def totals(api, expected=200, **changes):
    response = api.post("/sips/totals", json=plan(**changes))
    assert response.status_code == expected, response.text
    return response.json()


def test_invested_and_units_after_the_changes(api, db):
    before = totals(api)  # 10 November, December and January
    assert (before["invested"], before["units"], before["problem"]) == ("3000.00", "300.000000", None)
    changed = [
        {"sequence": 0, "date": "2023-11-10", "selected": False},
        {"sequence": 1, "date": "2023-12-10", "amount": "1500"},
    ]
    after = totals(api, changed=changed, sales=[{"date": "2024-01-20", "amount": "500"}])
    assert (after["invested"], after["units"], after["sold"]) == ("2000.00", "200.000000", "500.00")
    [sale] = after["trades"]
    assert (sale["units"], sale["nav_date"]) == ("50.000000", "2024-01-22")
    assert db.scalar(select(func.count(SIPS.id))) == db.scalar(select(func.count(Transactions.id))) == 0


def test_totals_are_what_creating_it_gives(api, with_stamp_duty):
    details = {
        "added": [{"date": "2023-12-01", "amount": "777"}],
        "sales": [{"date": "2024-01-15", "units": "60"}, {"date": "2023-12-20", "amount": "250"}],
    }
    expected = totals(api, **details)
    assert api.post("/sips", json=plan(**details)).status_code == 201
    held = api.get("/portfolio/mutual-funds/100").json()
    assert (held["invested"], held["units"]) == (expected["invested"], expected["units"])
    assert expected == {**expected, "with_earlier": False, "sold": "850.00", "problem": None}


@pytest.mark.parametrize(
    ("sale", "problem"),
    [
        ({"date": "2023-12-01", "amount": "1500"}, "only 100 are held"),
        ({"date": "2023-11-01", "everything": True}, "Nothing is held on 01 Nov 2023"),
    ],
)
def test_a_sale_of_too_much_is_explained_and_refused(api, db, sale, problem):
    assert problem in totals(api, sales=[sale])["problem"]
    response = api.post("/sips", json=plan(sales=[sale]))
    assert response.status_code == 422 and problem in response.json()["detail"]
    assert db.scalar(select(func.count(SIPS.id))) == 0


def test_a_sale_can_be_of_what_was_there_before(api):
    earlier = {"scheme_code": 100, "txn_type": "BUY", "txn_date": "2023-05-02", "amount": "5000"}
    assert api.post("/transactions", json=earlier).status_code == 201
    assert not totals(api)["with_earlier"] and totals(api)["units"] == "300.000000"
    after = totals(api, sales=[{"date": "2023-11-02", "amount": "4000"}])
    assert after["with_earlier"] and after["units"] == "400.000000" and after["problem"] is None


def test_no_date_selected_is_a_problem_not_an_error(api):
    none = [{"sequence": 0, "date": "2024-01-10", "selected": False}]
    assert (
        totals(api, start_date="2024-01-10", end_date="2024-01-31", changed=none)["problem"]
        == "Select at least one date"
    )


def test_a_sip_and_its_sales_are_saved_and_undone_together(api, db, add_account, nvidia):
    account = add_account()
    nvidia(WORDS, **heard(name="Alpha Fund", sip=SIP).model_dump())
    spoken = tell(api)["request_id"]
    details = {
        "account_id": account["id"],
        "voice_request_id": spoken,
        "sales": [{"date": "2024-01-15", "everything": True}],
    }
    assert api.post("/sips", json=plan(**details)).status_code == 201
    sale = db.scalar(select(Transactions).where(Transactions.txn_type == "SELL"))
    assert (sale.units, sale.amount, sale.sip_id) == (300, 3000, None) and sale.account_id
    assert db.scalar(select(VoiceRequests)).is_saved
    [activity, *_] = api.get("/activity").json()["items"]
    assert "SIP" in activity["title"]
    assert "purchases and 1 sale recorded" in activity["detail"]
    undone = api.post("/activity/undo", json={"ids": [activity["id"]]})
    assert undone.status_code == 200, undone.text
    assert db.scalar(select(func.count(Transactions.id))) == 0


# ---------- Trades without a SIP ----------


def trades(api, items, expected, url="/trades", **more):
    response = api.post(url, json={"scheme_code": 100, "trades": items, **more})
    assert response.status_code == expected, response.text
    return response.json() if response.content else None


def test_several_trades_at_once(api):
    items = [
        {"kind": "SELL", "date": "2023-08-01", "amount": "500"},
        {"kind": "BUY", "date": "2023-05-02", "amount": "2000"},
        {"kind": "BUY", "date": "2023-06-02", "units": "10", "nav": "20"},
    ]
    expected = trades(api, items, 200, "/trades/totals")
    assert [item["amount"] for item in expected["trades"]] == ["500.00", "2000.00", "200.00"]
    assert (expected["units"], expected["sold"]) == ("160.000000", "500.00")
    trades(api, items, 204)
    held = api.get("/portfolio/mutual-funds/100").json()
    assert (held["units"], held["invested"]) == (expected["units"], expected["invested"])
    [activity, *_] = api.get("/activity").json()["items"]
    assert (activity["title"], activity["detail"]) == ("Added 3 transactions of Alpha Fund", "2 purchases and 1 sale")


def test_a_list_is_saved_whole_or_not_at_all(api, db):
    items = [
        {"kind": "BUY", "date": "2023-05-02", "amount": "100"},
        {"kind": "SELL", "date": "2023-08-01", "amount": "500"},
    ]
    assert "only 10 are held" in trades(api, items, 422)["detail"]
    assert db.scalar(select(func.count(Transactions.id))) == 0
    assert "only 10 are held" in trades(api, items, 200, "/trades/totals")["problem"]


def test_shares_are_sold_whole_and_counted_after_a_split(api, db, yahoo):  # noqa: F811
    items = [
        {"kind": "BUY", "date": "2023-05-02", "units": "10"},
        {"kind": "SELL", "date": "2023-08-01", "amount": "390"},  # nearest to four at 100
        {"kind": "SELL", "date": "2024-01-22", "everything": True},  # after 1 became 5
    ]
    share = {"scheme_code": None, "symbol": ACME}
    after = trades(api, items, 200, "/trades/totals", **share)
    assert [item["units"] for item in after["trades"]] == ["10.000000", "4.000000", "30.000000"]
    assert after["units"] == "0.000000"
    trades(api, items, 204, **share)
    assert db.scalars(select(StockTransactions.quantity).order_by(StockTransactions.id)).all() == [10, 4, 30]


def test_somebody_elses_account_cannot_be_used(api, other_api, add_account):
    theirs = add_account(client=other_api)
    trades(api, [{"kind": "BUY", "date": "2023-05-02", "amount": "100"}], 404, account_id=theirs["id"])


@pytest.mark.parametrize(
    "trade",
    [
        {"kind": "BUY", "date": "2024-02-01", "amount": "100"},
        {"kind": "BUY", "date": "2023-05-02", "everything": True},
        {"kind": "SELL", "date": "2023-05-02"},
    ],
)
def test_impossible_trades(api, trade):
    trades(api, [trade], 422)


# ---------- Google's Gemini ----------

GEMINI = f"{settings.GEMINI_BASE_URL}/models/{settings.GEMINI_MODEL}:generateContent"


def gemini_says(network, answer, **more):
    part = {"text": json.dumps(answer)}
    network.add(responses.POST, GEMINI, json={"candidates": [{"content": {"parts": [part]}}]}, **more)


def test_gemini_works_alone(api, network, monkeypatch):
    monkeypatch.setattr(settings, "NVIDIA_API_KEY", SecretStr(""))
    monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("test-gemini-key"))
    assert api.get("/voice").json()["sent_to"] == ["Google Gemini"]
    gemini_says(network, {"words": WORDS})
    gemini_says(network, heard(name="Alpha Fund", sip=SIP).model_dump())
    assert tell(api)["sip"]["amount"] == "1000.00"
    speech, details = (call.request for call in network.calls)
    assert speech.headers["x-goog-api-key"] == "test-gemini-key" and "Authorization" not in speech.headers
    recording = json.loads(speech.body)["contents"][0]["parts"][0]["inlineData"]
    assert base64.b64decode(recording["data"]).startswith(b"RIFF")
    assert json.loads(details.body)["contents"][0]["parts"] == [{"text": WORDS}]


def test_gemini_takes_over_last(api, network, monkeypatch, nvidia):
    monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("test-gemini-key"))
    network.add(responses.POST, settings.NVIDIA_SPEECH_URL, status=401)
    gemini_says(network, {"words": WORDS})
    network.add(responses.POST, f"{settings.NVIDIA_BASE_URL}/chat/completions", status=401)
    gemini_says(network, heard(name="Alpha Fund", sip=SIP).model_dump())
    assert tell(api)["fund"]["scheme_code"] == 100
    voice_models.reset()


def test_an_odd_answer_of_gemini(api, network, monkeypatch):
    monkeypatch.setattr(settings, "NVIDIA_API_KEY", SecretStr(""))
    monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("test-gemini-key"))
    network.add(responses.POST, GEMINI, json={"candidates": []})
    assert "could not be made out" in tell(api, 503)["detail"]


def test_the_sample_sentences_can_all_be_right():
    """The rules must not throw away anything that a model hears correctly in them."""
    now = Situation("EXPENSE", ACCOUNTS, None, None, TODAY)
    for item in sentences("investment_sentences.json"):
        sip = item["sip"] and {
            "amount": item["sip"].get("amount"),
            "units": item["sip"].get("quantity"),
            "every": 1,
            "interval": item["sip"]["interval_unit"],
            "first_date": item["sip"]["start_date"],
            "last_date": item["sip"].get("end_date"),
            "purchases": item["sip"].get("installment_count"),
            "months": None,
        }
        changes = [altered(change["from_date"], change.get("to_date")) | change for change in item["changes"]]
        trades = [sold(trade["date"]) | trade for trade in item["trades"]]
        account = "HDFC" if item.get("account_id") else None
        answer = heard(name=item["name"], kind=item["kind"], sip=sip, changes=changes, trades=trades, account=account)
        draft = as_written(spoken_investments.check(answer, item["say"], now))
        assert differences(draft, {key: value for key, value in item.items() if key != "say"}) == []
        assert draft["notes"] == [], item["say"]

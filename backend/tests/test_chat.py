"""The chat, on Wednesday 31 January 2024. The models are never asked here: their answers are written down."""

import json
from pathlib import Path

import pytest
from sqlalchemy import select

from app.core.errors import SourceUnavailable
from app.models import SIPS, AccountEntries, VoiceRequests
from app.schemas.chat import HeardAsk, HeardChat
from app.schemas.spoken_investments import HeardInvestment
from app.schemas.voice import Heard
from app.services import voice_models
from app.services.chat_names import fitting
from tests.helpers import D
from tests.test_payment_changes import loan  # noqa: F401
from tests.test_recurring import add, found  # noqa: F401
from tests.test_sips import create, fund, show  # noqa: F401
from tests.test_voice import wav

NOTHING = {**dict.fromkeys(HeardAsk.model_fields), "names": [], "but_not": []}
DEPOSIT = {
    "name": "Kotak RD",
    "institution": "Kotak",
    "start_date": "2024-01-15",
    "amount": "5000",
    "rate": "7",
    "maturity_date": "2026-01-15",
    "compounding": "4",
}


@pytest.fixture
def say(api, monkeypatch):
    """Sends a message, with what the models make of it: the asks, then the details of anything new."""
    sent = []

    def extract(instructions, words, form):
        sent.append((form, instructions, words))
        return answers.pop(0)

    answers = []
    monkeypatch.setattr(voice_models, "extract", extract)

    def send(text, *asks, details=(), earlier=(), expected=200, client=api, sip_id=None):
        from app.services.rate_limiter import chat_throttle

        chat_throttle.reset()
        answers[:] = [HeardChat(asks=[{**NOTHING, "thing": "OTHER", **ask} for ask in asks]), *details]
        response = client.post("/chat", json={"text": text, "earlier": list(earlier), "sip_id": sip_id})
        assert response.status_code == expected, response.text
        return response.json()["parts"] if expected == 200 else response.json()["detail"]

    send.sent = sent
    return send


@pytest.fixture
def funds(api, make_fund):
    """Three SIPs in mutual funds, for 1,000, 2,000 and 3,000."""
    make_fund(101, "Beta Small Cap Fund", nav="10")
    make_fund(102, "Beta Large Cap Fund", nav="10")
    return [
        create(api),
        *(
            create(api, scheme_code=code, amount=size, start_date="2024-02-10")
            for code, size in ((101, 2000), (102, 3000))
        ),
    ]


def change(**fields):
    return {"do": "CHANGE", "thing": "SIP", **fields}


RAISE = change(all_of_them=True, sip_kind="FUND", way="MORE", amount=500)


def sizes(part) -> dict:
    return {
        item["name"]: (item["before"]["amount"], item["after"]["amount"], item["is_sure"]) for item in part["changes"]
    }


def test_all_sips_by_500_rupees(api, db, say, funds):
    [part] = say("Increase all my mutual fund SIPs by 500 rupees", RAISE)
    assert part["type"] == "PAYMENTS" and part["notes"] == []
    assert sizes(part) == {
        "Alpha Fund": ("1000.00", "1500.00", True),
        "Beta Small Cap Fund": ("2000.00", "2500.00", True),
        "Beta Large Cap Fund": ("3000.00", "3500.00", True),
    }
    # Nothing is saved before the user confirms
    assert db.scalars(select(SIPS.amount).order_by(SIPS.id)).all() == [D(1000), D(2000), D(3000)]
    response = api.post("/recurring/changes", json={"changes": [item["change"] for item in part["changes"]]})
    assert response.status_code == 204, response.text
    db.expire_all()
    assert db.scalars(select(SIPS.amount).order_by(SIPS.id)).all() == [D(1500), D(2500), D(3500)]


def test_names_picks_and_exceptions(say, funds):
    words = "Make the beta small cap SIP 3000 and raise the others by 10%"
    [part] = say(words, change(names=["beta smallcap"], way="TO", amount=3000))
    assert sizes(part) == {"Beta Small Cap Fund": ("2000.00", "3000.00", True)}
    # Two fit, so the user ticks the one that was meant
    [part] = say("beta to 3000", change(names=["Beta"], way="TO", amount=3000.0))
    assert sizes(part) == {"Beta Small Cap Fund": ("2000.00", "3000.00", False)}
    assert part["notes"] == ["Beta Large Cap Fund: It is like that already."]
    [part] = say("10% more but not alpha", change(all_of_them=True, but_not=["Alpha"], way="MORE", percent=10))
    assert {after for _, after, _ in sizes(part).values()} == {"2200.00", "3300.00"}


def test_two_changes_to_one_payment_become_one_line(say, funds, add_account):
    axis = add_account("Axis")
    [part] = say(
        "Alpha 1,700 from Axis, every two weeks on the 9th",
        change(names=["Alpha"], way="TO", amount=1700),
        change(names=["Alpha"], account="Axis", date="2024-02-09", every=2, interval="WEEK"),
    )
    [item] = part["changes"]
    after = item["after"]
    assert (after["amount"], after["account_id"], after["next_date"]) == ("1700.00", axis["id"], "2024-02-09")
    assert (item["before"]["frequency"], after["frequency"]) == ("Every month", "Every 2 weeks on Friday")


SECOND_MONDAY = {"weekday": "MONDAY", "week": "SECOND", "every": 1, "interval": "MONTH"}


def confirm(api, part):
    response = api.post("/recurring/changes", json={"changes": [item["change"] for item in part["changes"]]})
    assert response.status_code == 204, response.text


def kept(before: dict, after: dict, *changed: str) -> None:
    """All of a SIP or payment is as it was, apart from what was asked for."""
    assert {name for name in before if before[name] != after[name]} == set(changed)


def test_only_the_amount_changes_when_only_that_was_said(api, say, add_account):
    plan = {"interval_count": 2, "interval_unit": "WEEK", "start_date": "2024-02-09", "end_date": "2025-01-31"}
    sip = create(api, **plan, account_id=add_account()["id"])
    first, second = (item["id"] for item in show(api, sip["id"])["installments"][:2])
    assert api.patch(f"/sips/{sip['id']}/installments", json={"ids": [second], "skipped": True}).status_code == 200
    before = api.get(f"/sips/{sip['id']}").json()
    dates = [(item["date"], item["status"]) for item in show(api, sip["id"])["installments"]]
    # A model may take "a month" for a rhythm
    [part] = say(
        "Update this SIP to 2.5k a month", change(way="TO", amount=2500, every=1, interval="MONTH"), sip_id=sip["id"]
    )
    [item] = part["changes"]
    assert {name for name, value in item["change"].items() if value} == {"sip_id", "amount"}
    assert "It stays every 2 weeks on Friday" in part["notes"][0]
    confirm(api, part)
    kept(before, api.get(f"/sips/{sip['id']}").json(), "amount", "next_purchase")
    assert [(item["date"], item["status"]) for item in show(api, sip["id"])["installments"]] == dates


def test_the_amount_and_the_day_change_together(api, say, funds, add_account, add):  # noqa: F811
    words = "Update this SIP to 2.5k a month and shift it to the second Monday of every month"
    before = api.get(f"/sips/{funds[1]['id']}").json()
    [part] = say(words, change(names=["this SIP"], way="TO", amount=2500, **SECOND_MONDAY), sip_id=funds[1]["id"])
    [item] = part["changes"]
    assert (item["name"], item["is_sure"], part["notes"]) == ("Beta Small Cap Fund", True, [])
    confirm(api, part)
    after = api.get(f"/sips/{funds[1]['id']}").json()
    assert (after["amount"], after["next_date"], after["repeat_on"]) == ("2500.00", "2024-02-12", "SAME_WEEKDAY")
    assert after["frequency"] == "Every month on the second Monday"
    assert after["end_date"] == before["end_date"] and after["account_id"] == before["account_id"]
    dates = [item["date"] for item in show(api, after["id"])["installments"] if item["status"] == "SCHEDULED"]
    assert dates[:3] == ["2024-02-12", "2024-03-11", "2024-04-08"]
    # The same for any other payment, whose category and note stay too
    add(add_account(), note="Family plan", end_date="2024-12-31")
    plan = found(api)[0]
    [part] = say(
        "netflix to the last Friday", {**change(names=["netflix"], weekday="FRIDAY", week="LAST"), "thing": "PAYMENT"}
    )
    confirm(api, part)
    now = found(api)[0]
    kept(plan, now, "frequency", "next_date", "plan")
    kept(plan["plan"], now["plan"], "repeat_on")
    assert (now["frequency"], now["next_date"]) == ("Every month on the last Friday", "2024-02-23")


def test_a_new_day_moves_a_payment_within_its_month(api, say, add_account, add):  # noqa: F811
    add(add_account(), interval_count=3, start_date="2024-04-12")

    def said(text, **fields):
        [part] = say(text, {**change(names=["netflix"]), "thing": "PAYMENT", **fields})
        return part

    def moved(text, **fields):
        after = said(text, **fields)["changes"][0]["after"]
        return after["next_date"], after["frequency"]

    # A model may also name the next 5th there is
    assert moved("Netflix on the 5th", day_of_month=5) == ("2024-04-05", "Every 3 months")
    assert moved("second Monday", weekday="MONDAY", week="SECOND") == (
        "2024-04-08",
        "Every 3 months on the second Monday",
    )
    assert moved("from 20 March", date="2024-03-20") == ("2024-03-20", "Every 3 months")
    assert moved("Mondays from 20 March", date="2024-03-20", weekday="MONDAY", interval="WEEK")[0] == "2024-03-25"
    part = said("on the 31st", day_of_month=31)
    assert part["changes"][0]["after"]["next_date"] == "2024-04-30" and "no day 31" in part["notes"][0]
    assert "which one of the month" in said("on a Monday", weekday="MONDAY")["text"]
    assert "like that already" in said("every three months", every=3, interval="MONTH")["text"]
    confirm(api, said("second Monday", weekday="MONDAY", week="SECOND"))
    # Which Monday it is stays when only the weekday or the rhythm is said
    assert moved("on Tuesday instead", weekday="TUESDAY")[1] == "Every 3 months on the second Tuesday"
    assert moved("every month", every=1, interval="MONTH") == ("2024-04-08", "Every month on the second Monday")


def test_the_form_keeps_what_was_not_said(api, say, add_account, add):  # noqa: F811
    add(add_account())
    ask = {**change(names=["netflix"], way="MORE", amount=100, new_name="Netflix 4K"), "thing": "PAYMENT"}
    [part] = say("Netflix is 100 more a month, call it Netflix 4K", {**ask, "every": 1, "interval": "MONTH"})
    values = {name: value for name, value in part["values"].items() if value is not None}
    assert values == {"name": "Netflix 4K", "amount": "600.00"}
    [part] = say("Netflix 4K on the second Monday", {**ask, "amount": None, "way": None, **SECOND_MONDAY})
    assert (part["values"]["date"], part["values"]["repeat_on"]) == ("2024-02-12", "SAME_WEEKDAY")


def test_something_new_can_start_on_a_second_monday(say, funds):
    [part] = say("Gym 1500 every second Monday", {"do": "ADD", "thing": "PAYMENT", "names": ["Gym"], **SECOND_MONDAY})
    assert (part["values"]["date"], part["values"]["repeat_on"]) == ("2024-02-12", "SAME_WEEKDAY")
    sip = {"amount": 5000, "units": None, "every": 1, "interval": "MONTH", "first_date": None}
    sip |= {"last_date": None, "purchases": None, "months": None}
    draft = HeardInvestment(name="Alpha", kind="FUND", sip=sip, changes=[], trades=[], account=None, others=None)
    words = "Start a SIP of 5000 in Alpha on the second Monday of every month"
    [part] = say(words, {"do": "ADD", "thing": "SIP", "names": ["Alpha"], **SECOND_MONDAY}, details=[draft])
    assert part["draft"]["sip"]["repeat_on"] == "SAME_WEEKDAY" and part["draft"]["sip"]["start_date"] == "2024-02-12"


def test_this_sip_is_never_one_of_somebody_else(say, funds, other_api):
    text = "Update this SIP to 2.5k"
    assert say(text, change(way="TO", amount=2500), sip_id=funds[0]["id"], client=other_api, expected=404)


def test_an_amount_that_was_not_said_is_pointed_out(say, funds):
    [part] = say("Raise all SIPs by five hundred", change(all_of_them=True, way="MORE", amount=5000))
    assert "Check the amounts" in part["notes"][0]


def test_payments_emis_and_what_there_is_not(api, say, add_account, add, loan):  # noqa: F811
    add(add_account())
    [part] = say("Cancel Netflix", {"do": "STOP", "thing": "PAYMENT", "names": ["Netflix"]})
    assert part["changes"][0]["after"]["status"] == "STOPPED"
    [part] = say("Home loan EMI is 20000", {**change(names=["home loan"], way="TO", amount=20000), "thing": "PAYMENT"})
    assert (part["changes"][0]["kind"], part["changes"][0]["after"]["amount"]) == ("EMI", "20000.00")
    [part] = say("Cancel Hotstar", {"do": "STOP", "thing": "PAYMENT", "names": ["Hotstar"]})
    assert part == {"type": "TEXT", "text": "Nothing called Hotstar repeats in Kosh."}
    [part] = say("Skip netflix", {"do": "SKIP", "thing": "PAYMENT", "names": ["netflix"]})
    assert part["changes"][0]["change"]["skip"] == "2024-02-05"
    assert part["changes"][0]["after"]["next_date"] == "2024-03-05"


def test_a_recurring_deposit_opens_its_own_form(api, say):
    assert api.post("/investments", json={"type": "BANK_RD", "values": DEPOSIT}).status_code < 300
    [part] = say("Make the Kotak RD 6000", change(names=["Kotak RD"], way="TO", amount=6000))
    assert (part["type"], part["thing"], part["values"]["amount"]) == ("FORM", "ASSET", "6000.00")
    assert [item["name"] for item in part["found"]] == ["Kotak RD"]


def test_a_new_transaction_is_filled_in(say, add_account, api):
    account = add_account()
    draft = Heard(kind="EXPENSE", amount=450, payee="Swiggy", account="HDFC", to_account=None, date=None, note=None)
    ask = {"do": "ADD", "thing": "TRANSACTION", "names": ["Swiggy"], "amount": 450}
    [part] = say("Paid 450 to Swiggy from HDFC", ask, details=[draft])
    assert part["type"] == "MONEY" and part["draft"]["account_id"] == account["id"]
    assert [form for form, *_ in say.sent] == [HeardChat, Heard]
    [part] = say("Paid 450 to Swiggy", ask, details=[draft])
    assert part["draft"]["request_id"]


def test_without_an_account_it_says_what_to_do_first(say):
    [part] = say("Paid 450 to Swiggy", {"do": "ADD", "thing": "TRANSACTION", "amount": 450})
    assert (part["type"], part["to"]) == ("OPEN", "/accounts")


def test_a_new_sip_is_filled_in(say, funds):
    sip = {"amount": 5000, "units": None, "every": 1, "interval": "MONTH", "first_date": "2024-02-05"}
    sip |= {"last_date": None, "purchases": None, "months": None}
    draft = HeardInvestment(name="Alpha", kind="FUND", sip=sip, changes=[], trades=[], account=None, others=None)
    words = "Start a SIP of 5000 in Alpha on the 5th of February"
    [part] = say(words, {"do": "ADD", "thing": "SIP", "names": ["Alpha"]}, details=[draft])
    assert part["type"] == "INVESTMENT" and part["draft"]["fund"]["scheme_code"] == 100


def test_transactions_are_found_to_change_or_delete(say, add_account, add_entry):
    account = add_account()
    for amount, day in (("450", "2024-01-30"), ("320", "2024-01-29")):
        add_entry(account, amount, payee="Swiggy", entry_date=day)
    ask = {"thing": "TRANSACTION", "names": ["Swiggy"], "old_amount": 450}
    [part] = say("Swiggy was 540, not 450", {**ask, "do": "CHANGE", "way": "TO", "amount": 540})
    assert [item["entry"]["amount"] for item in part["found"]] == ["450.00"] and part["values"]["amount"] == "540.00"
    [part] = say("Delete all Swiggy orders", {"do": "DELETE", "thing": "TRANSACTION", "names": ["Swiggy"]})
    assert part["type"] == "DELETE" and part["total"] == len(part["found"]) == 2
    [part] = say("Delete the Uber ride", {"do": "DELETE", "thing": "TRANSACTION", "names": ["Uber"]})
    assert part["type"] == "TEXT"


def test_accounts_loans_goals_and_categories(api, say, add_account, loan):  # noqa: F811
    account = add_account("Axis")
    [part] = say("Axis balance is 41200", {**change(names=["Axis"], way="TO", amount=41200), "thing": "ACCOUNT"})
    assert (part["step"], part["before"], part["after"]) == ("SET_BALANCE", "₹10,000", "₹41,200")
    assert part["ref"] == account["id"]
    [part] = say("I owe 8 lakh on the home loan", {**change(names=["home loan"], amount=800000), "thing": "LOAN"})
    assert (part["step"], part["before"], part["after"]) == ("SET_OWED", "₹9,00,000", "₹8,00,000")
    [part] = say("Delete Axis", {"do": "DELETE", "thing": "ACCOUNT", "names": ["Axis"]})
    assert part["found"][0]["ref"] == account["id"]
    [part] = say("Close Axis", {"do": "STOP", "thing": "ACCOUNT", "names": ["Axis"]})
    assert part["step"] == "CLOSE_ACCOUNT"
    [part] = say("Goal of 5 lakh for a car", {"do": "ADD", "thing": "GOAL", "names": ["Car"], "amount": 500000})
    assert (part["type"], part["values"]["name"], part["values"]["amount"]) == ("FORM", "Car", "500000.00")
    [part] = say("Add an ICICI credit card", {"do": "ADD", "thing": "ACCOUNT", "names": ["ICICI credit card"]})
    assert (part["values"]["bank"], part["values"]["account_type"]) == ("ICICI Bank", "CREDIT_CARD")
    [part] = say("Add a fixed deposit", {"do": "ADD", "thing": "ASSET", "note": "fixed deposit"})
    assert part["values"]["asset_type"] == "BANK_FD"
    [part] = say("New category Pets", {"do": "ADD", "thing": "CATEGORY", "names": ["Pets"]})
    assert (part["step"], part["after"]) == ("ADD_CATEGORY", "Pets")
    ask = {"do": "ADD", "thing": "RULE", "names": ["BigBasket"], "category": "groceries"}
    [part] = say("Always put BigBasket under groceries", ask)
    assert part["step"] == "ADD_RULE" and "Groceries" in part["after"]
    [part] = say("Put it under zebras", {**ask, "category": "zebras"})
    assert part["type"] == "TEXT" and "zebras" in part["text"]


def test_pages_and_what_it_cannot_do(say):
    [part] = say("Show my goals", {"do": "OPEN", "thing": "GOAL", "page": "GOALS"})
    assert (part["type"], part["to"]) == ("OPEN", "/goals")
    [part] = say("Show Axis small cap", {"do": "OPEN", "thing": "HOLDING", "names": ["Axis small cap"]})
    assert part["to"] == "/search?q=Axis%20small%20cap"
    [part] = say("Tell me a joke")
    assert part["type"] == "TEXT" and "SIPs" in part["text"]


def test_the_models_never_see_money_or_account_numbers(say, add_account, funds):
    add_account("Axis 55512345", balance="98765")
    say("Raise all SIPs by 500", RAISE, earlier=["my SIPs"])
    _, instructions, words = say.sent[0]
    assert "Axis" in instructions and "- my SIPs" in words
    assert not any(secret in instructions + words for secret in ("55512345", "98765", "Alpha", "1000.00"))


def test_what_was_asked_is_recorded_and_marked_when_saved(api, db, say, funds, monkeypatch):
    [part] = say("Increase all my mutual fund SIPs by 500 rupees", RAISE)
    request = db.scalar(select(VoiceRequests))
    assert (request.status, request.is_saved) == ("FILLED", False)
    from app.services.rate_limiter import chat_throttle

    chat_throttle.reset()
    monkeypatch.setattr(voice_models, "extract", lambda *_: HeardChat(asks=[HeardAsk(**{**NOTHING, **RAISE})]))
    answer = api.post("/chat", json={"text": "Increase all by 500"}).json()
    body = {"changes": [answer["parts"][0]["changes"][0]["change"]], "voice_request_id": answer["request_id"]}
    assert api.post("/recurring/changes", json=body).status_code == 204
    db.expire_all()
    assert db.scalars(select(VoiceRequests.is_saved).order_by(VoiceRequests.id)).all() == [False, True]


def test_spoken_messages_and_silence(api, monkeypatch, funds):
    from app.services.rate_limiter import voice_throttle

    monkeypatch.setattr(voice_models, "transcribe", lambda _: "raise all SIPs by 500")
    monkeypatch.setattr(voice_models, "extract", lambda *_: HeardChat(asks=[HeardAsk(**{**NOTHING, **RAISE})]))
    file = {"file": ("speech.wav", wav(), "audio/wav")}
    answer = api.post("/chat/spoken", files=file, data={"earlier": ["one", "two"]})
    assert answer.status_code == 200, answer.text
    assert answer.json()["transcript"] == "raise all SIPs by 500" and len(answer.json()["parts"][0]["changes"]) == 3
    voice_throttle.reset()
    monkeypatch.setattr(voice_models, "transcribe", lambda _: " ")
    assert "No words" in api.post("/chat/spoken", files=file).json()["detail"]


def test_limits_and_failures(api, client, db, say, monkeypatch):
    assert client.post("/chat", json={"text": "hello"}).status_code == 401
    assert api.post("/chat", json={"text": "  "}).status_code == 422
    say("hello")
    assert api.post("/chat", json={"text": "again"}).status_code == 429

    def fail(*_):
        raise SourceUnavailable("No model answers")

    from app.services.rate_limiter import chat_throttle

    chat_throttle.reset()
    monkeypatch.setattr(voice_models, "extract", fail)
    assert api.post("/chat", json={"text": "again"}).status_code == 503
    assert db.scalars(select(VoiceRequests.status).order_by(VoiceRequests.id)).all() == ["FILLED", "FAILED"]
    assert db.scalar(select(AccountEntries.id)) is None


def test_nobody_hears_of_the_things_of_others(say, other_api, funds):
    [part] = say("Raise all SIPs by 500", RAISE, client=other_api)
    assert part["type"] == "TEXT"


@pytest.mark.parametrize(
    ("name", "expected"),
    [
        ("parag parikh", ["Parag Parikh Flexi Cap Fund"]),
        ("flexi cap", ["Parag Parikh Flexi Cap Fund", "HDFC Flexi Cap Fund"]),
        ("HDFC flexicap", ["HDFC Flexi Cap Fund"]),
        ("nipon small cap", ["Nippon India Small Cap Fund"]),
        ("my rent", ["Rent"]),
        ("zebra", []),
    ],
)
def test_names_are_said_loosely(name, expected):
    names = [
        "Parag Parikh Flexi Cap Fund",
        "HDFC Flexi Cap Fund",
        "Nippon India Small Cap Fund",
        "Rent",
        "Current bill",
    ]
    assert fitting(name, names, str) == expected


def test_the_sentences_for_the_real_models_fit_the_form():
    """scripts/try_voice.py --chat compares them with what a model answers."""
    for item in json.loads((Path(__file__).parent / "chat_sentences.json").read_text(encoding="utf-8")):
        HeardChat(asks=[{**NOTHING, "thing": "OTHER", **ask} for ask in item["asks"]])

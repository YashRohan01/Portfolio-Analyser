"""Groq hears and NVIDIA fills in the form. When one doesn't answer: growing waits, then the other one."""

import json

import pytest
import requests
import responses
from pydantic import SecretStr
from sqlalchemy import select

from app.core.config import settings
from app.models import VoiceRequests
from app.services import rate_limiter, voice_models
from app.services.rate_limiter import voice_throttle
from tests.test_voice import CHAT, EMPTY, SPEECH, called, speak, waits  # noqa: F401

GROQ_SPEECH = f"{settings.GROQ_BASE_URL}/audio/transcriptions"
GROQ_CHAT = f"{settings.GROQ_BASE_URL}/chat/completions"


@pytest.fixture(autouse=True)
def groq_key(monkeypatch, add_account):
    monkeypatch.setattr(settings, "GROQ_API_KEY", SecretStr("test-groq-key"))
    add_account()


@pytest.fixture
def clock(monkeypatch) -> list[float]:
    now = [1000.0]
    monkeypatch.setattr(rate_limiter.time, "monotonic", lambda: now[0])
    return now


def words(network, url, text="Paid 450", **more):
    network.add(responses.POST, url, json={"text": text, **more})


def details(network, url, **found):
    message = {"role": "assistant", "content": json.dumps({**EMPTY, "amount": 450, **found})}
    network.add(responses.POST, url, json={"choices": [{"message": message}]})


def speak_again(api):
    voice_throttle.reset()
    return speak(api)


def test_groq_hears_and_nvidia_fills_in_the_form(api, network):
    words(network, GROQ_SPEECH)
    details(network, CHAT)
    assert speak(api).json()["amount"] == "450.00"
    assert called(network) == [GROQ_SPEECH, CHAT]


def test_the_waits_between_tries_double(api, network, waits):  # noqa: F811
    network.add(responses.POST, GROQ_SPEECH, status=503)
    words(network, SPEECH)
    details(network, CHAT)
    response = speak(api)
    assert response.json()["amount"] == "450.00"
    assert called(network) == [GROQ_SPEECH, GROQ_SPEECH, GROQ_SPEECH, SPEECH, CHAT]
    assert waits == [0.5, 1.0]


def test_a_second_try_that_works_needs_no_backup(api, network, waits):  # noqa: F811
    network.add(responses.POST, GROQ_SPEECH, status=503)
    words(network, GROQ_SPEECH)
    details(network, CHAT)
    assert speak(api).status_code == 200
    assert called(network) == [GROQ_SPEECH, GROQ_SPEECH, CHAT]
    assert waits == [0.5]


@pytest.mark.parametrize(("asked", "tries"), [("2", 3), ("60", 1), ("Wed, 21 Oct 2026 07:28:00 GMT", 3)])
def test_the_wait_that_a_service_asks_for(api, network, waits, asked, tries):  # noqa: F811
    network.add(responses.POST, GROQ_SPEECH, status=429, headers={"Retry-After": asked})
    words(network, SPEECH)
    details(network, CHAT)
    assert speak(api).status_code == 200
    assert called(network).count(GROQ_SPEECH) == tries  # a long wait goes to NVIDIA at once
    assert waits == ([2, 2] if asked == "2" else [0.5, 1.0][: tries - 1])


def test_a_refused_key_is_not_tried_again(api, network, waits):  # noqa: F811
    network.add(responses.POST, GROQ_SPEECH, status=401)
    words(network, SPEECH)
    details(network, CHAT)
    assert speak(api).status_code == 200
    assert called(network) == [GROQ_SPEECH, SPEECH, CHAT]
    assert waits == []


def test_a_slow_answer_uses_up_the_time(api, network, clock):
    def slow(request):
        assert request.req_kwargs["timeout"] == voice_models.SECONDS
        clock[0] += voice_models.SECONDS
        raise requests.ReadTimeout

    network.add_callback(responses.POST, GROQ_SPEECH, slow)
    words(network, SPEECH)
    details(network, CHAT)
    assert speak(api).status_code == 200
    assert called(network) == [GROQ_SPEECH, SPEECH, CHAT]


@pytest.mark.parametrize(
    ("answer", "tries"),
    [
        ({"status": 500, "json": {"detail": "down"}}, 3),
        ({"status": 429, "json": {"title": "Too Many Requests"}}, 3),
        ({"body": requests.ConnectTimeout()}, 3),
        ({"status": 401, "json": {"title": "Unauthorized"}}, 1),
        ({"json": {"choices": [{"message": {"role": "assistant", "content": "Sure! Here you go"}}]}}, 1),
    ],
    ids=["down", "limited", "timeout", "refused key", "not a form"],
)
def test_groq_fills_in_the_form(api, network, answer, tries):
    words(network, GROQ_SPEECH, "Paid 450 to Swiggy")
    network.add(responses.POST, CHAT, **answer)
    details(network, GROQ_CHAT, payee="Swiggy")
    draft = speak(api).json()
    assert (draft["amount"], draft["payee"]) == ("450.00", "Swiggy")
    assert called(network) == [GROQ_SPEECH, *[CHAT] * tries, GROQ_CHAT]


def test_what_groq_is_sent(api, network, monkeypatch, db):
    monkeypatch.setattr(settings, "NVIDIA_API_KEY", SecretStr(""))  # Groq alone is enough
    assert api.get("/voice").json() == {
        "enabled": True,
        "max_seconds": 30,
        "investment_seconds": 90,
        "sent_to": ["Groq"],
    }
    words(network, GROQ_SPEECH)
    details(network, GROQ_CHAT)
    assert speak(api).status_code == 200
    speech, chat = (call.request for call in network.calls)
    assert speech.headers["Authorization"] == chat.headers["Authorization"] == "Bearer test-groq-key"
    assert settings.GROQ_SPEECH_MODEL.encode() in speech.body
    body = json.loads(chat.body)
    assert body["model"] == settings.GROQ_CHAT_MODEL
    assert body["messages"][1] == {"role": "user", "content": "Paid 450"}
    form = body["response_format"]["json_schema"]
    assert form["strict"] and set(form["schema"]["required"]) == set(form["schema"]["properties"])
    assert "asha@example.com" not in chat.body.decode()


def test_the_companies_are_named(api):
    assert api.get("/voice").json()["sent_to"] == ["NVIDIA", "Groq"]


def test_words_made_up_for_silence(api, network):
    words(network, GROQ_SPEECH, " Thank you.", segments=[{"no_speech_prob": 0.93}])
    response = speak(api)
    assert response.status_code == 422
    assert "No words were heard" in response.json()["detail"]


def test_nobody_answers(api, network, db):
    network.add(responses.POST, GROQ_SPEECH, status=503)
    network.add(responses.POST, SPEECH, status=503)
    response = speak(api)
    assert response.status_code == 503
    assert "type it instead" in response.json()["detail"]
    assert called(network) == [GROQ_SPEECH] * 3 + [SPEECH] * 3
    assert db.scalars(select(VoiceRequests.status)).all() == ["FAILED"]


def test_a_model_that_failed_rests_longer_each_time(api, network, clock):
    network.add(responses.POST, GROQ_SPEECH, status=401)
    words(network, SPEECH)
    details(network, CHAT)
    for rest in (30, 60, 120, 240, 480, 900, 900):
        for later, asked in ((0, 1), (rest - 1, 0)):
            clock[0] += later
            before = called(network).count(GROQ_SPEECH)
            assert speak_again(api).status_code == 200
            assert called(network).count(GROQ_SPEECH) - before == asked, (rest, later)
        clock[0] += 1


def test_an_answer_ends_the_rest(api, network, clock):
    network.add(responses.POST, GROQ_SPEECH, status=401)
    words(network, GROQ_SPEECH)
    network.add(responses.POST, GROQ_SPEECH, status=401)
    words(network, SPEECH)
    details(network, CHAT)
    speak_again(api)
    clock[0] += 30
    speak_again(api)  # it works again
    speak_again(api)  # and fails: that is the first time once more
    clock[0] += 30
    before = called(network).count(GROQ_SPEECH)
    speak_again(api)
    assert called(network).count(GROQ_SPEECH) == before + 1


def test_both_companies_full(api, network, clock, monkeypatch):
    monkeypatch.setattr(settings, "NVIDIA_REQUESTS_PER_MINUTE", 2)
    monkeypatch.setattr(settings, "GROQ_REQUESTS_PER_MINUTE", 2)
    words(network, GROQ_SPEECH)
    details(network, CHAT)
    assert [speak_again(api).status_code for _ in range(3)] == [200, 200, 429]
    assert called(network) == [GROQ_SPEECH, CHAT] * 2


def test_the_last_room_of_a_company_is_used(api, network, clock, monkeypatch):
    monkeypatch.setattr(settings, "NVIDIA_REQUESTS_PER_MINUTE", 3)
    monkeypatch.setattr(settings, "GROQ_REQUESTS_PER_MINUTE", 1)
    for url in (SPEECH, GROQ_SPEECH):
        words(network, url)
    details(network, CHAT)
    assert [speak_again(api).status_code for _ in range(3)] == [200, 200, 429]
    assert called(network) == [GROQ_SPEECH, CHAT, SPEECH, CHAT]

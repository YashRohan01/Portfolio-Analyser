"""NVIDIA's hosted models: speech to text, and one chat model that finds the details in the words."""

import logging
from functools import lru_cache

import requests
from langchain_core.exceptions import OutputParserException
from langchain_core.messages import HumanMessage, SystemMessage
from langchain_core.output_parsers import PydanticOutputParser
from langchain_core.runnables import Runnable
from langchain_nvidia_ai_endpoints import ChatNVIDIA

from app.core.config import settings
from app.core.errors import SourceUnavailable
from app.schemas.voice import Heard

log = logging.getLogger(__name__)

REQUESTS_PER_RECORDING = 2  # one for the speech, one for the details
SPEECH_TIMEOUT = 30
CHAT_TIMEOUT = 20
UNAVAILABLE = "Speech is not available right now. Try again in a while, or type it instead."
UNCLEAR = "That could not be made out. Try again, or type it instead."


def transcribe(audio: bytes) -> str:
    try:
        response = requests.post(
            settings.NVIDIA_SPEECH_URL,
            headers={"Authorization": f"Bearer {settings.NVIDIA_API_KEY.get_secret_value()}"},
            files={"file": ("speech.wav", audio, "audio/wav")},
            data={"language": settings.NVIDIA_SPEECH_LANGUAGE},
            timeout=SPEECH_TIMEOUT,
        )
        response.raise_for_status()
        return str(response.json()["text"] or "").strip()
    except (requests.RequestException, KeyError, TypeError, ValueError) as exc:
        status = getattr(getattr(exc, "response", None), "status_code", None)
        log.warning("Speech to text failed: %s %s", type(exc).__name__, status or "")
        raise SourceUnavailable(UNAVAILABLE) from exc


@lru_cache(maxsize=1)
def _extractor() -> Runnable:
    chat = ChatNVIDIA(
        model=settings.NVIDIA_CHAT_MODEL,
        base_url=settings.NVIDIA_BASE_URL,
        api_key=settings.NVIDIA_API_KEY.get_secret_value(),
        temperature=0,
        max_completion_tokens=300,
        timeout=CHAT_TIMEOUT,
        usage_telemetry_enabled=False,  # the library reports its use to NVIDIA by itself unless told not to
    )
    # Its own with_structured_output retries in other formats, which would be up to three calls instead of one
    answer = {
        "type": "json_schema",
        "json_schema": {"name": "transaction", "schema": Heard.model_json_schema(), "strict": True},
    }
    return chat.bind(response_format=answer, thinking_mode=False) | PydanticOutputParser(pydantic_object=Heard)


def extract(instructions: str, words: str) -> Heard:
    """The details of the transaction in the words, in one request."""
    try:
        return _extractor().invoke([SystemMessage(instructions), HumanMessage(words)])
    except OutputParserException as exc:
        log.warning("The chat model did not answer in the agreed form")
        raise SourceUnavailable(UNCLEAR) from exc
    except Exception as exc:  # the library raises plain exceptions for refused requests
        log.warning("Finding the details failed: %s %s", type(exc).__name__, str(exc).split("\n")[0][:80])
        raise SourceUnavailable(UNAVAILABLE) from exc

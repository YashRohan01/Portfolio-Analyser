"""NVIDIA's hosted models: speech to text, and one chat model that finds the details in the words."""

import re

import requests
from langchain_core.exceptions import OutputParserException
from langchain_core.messages import HumanMessage, SystemMessage
from langchain_core.output_parsers import PydanticOutputParser
from langchain_core.runnables import Runnable
from langchain_nvidia_ai_endpoints import ChatNVIDIA
from pydantic import BaseModel

from app.clients.model_errors import no_answer, odd_answer, refused, send
from app.core.config import settings
from app.schemas.voice import Heard

NAME = "NVIDIA"


def transcribe(audio: bytes, timeout: float) -> str:
    response = send(
        settings.NVIDIA_SPEECH_URL,
        key=settings.NVIDIA_API_KEY.get_secret_value(),
        files={"file": ("speech.wav", audio, "audio/wav")},
        data={"language": settings.NVIDIA_SPEECH_LANGUAGE},
        timeout=timeout,
    )
    try:
        return str(response.json()["text"] or "").strip()
    except (KeyError, TypeError, ValueError) as exc:
        raise odd_answer() from exc


def _extractor(timeout: float, form: type[BaseModel] = Heard) -> Runnable:
    # Its own with_structured_output retries in other formats, which would be up to three calls instead of one
    answer = {
        "type": "json_schema",
        "json_schema": {"name": "transaction", "schema": form.model_json_schema(), "strict": True},
    }
    chat = ChatNVIDIA(
        model=settings.NVIDIA_CHAT_MODEL,
        base_url=settings.NVIDIA_BASE_URL,
        api_key=settings.NVIDIA_API_KEY.get_secret_value(),
        temperature=0,
        max_completion_tokens=300 if form is Heard else 2000,
        timeout=timeout,
        usage_telemetry_enabled=False,  # the library reports its use to NVIDIA by itself unless told not to
    )
    return chat.bind(response_format=answer, thinking_mode=False) | PydanticOutputParser(pydantic_object=form)


def extract[Form: BaseModel](instructions: str, words: str, timeout: float, form: type[Form] = Heard) -> Form:
    """The details in the words, in one request."""
    try:
        return _extractor(timeout, form).invoke([SystemMessage(instructions), HumanMessage(words)])
    except OutputParserException as exc:
        raise odd_answer() from exc
    except requests.RequestException as exc:
        raise no_answer(exc) from exc
    except Exception as exc:  # the library raises plain exceptions for refused requests, as "[429] Too Many Requests"
        status = re.match(r"\[(\d{3})\]", str(exc))
        raise refused(int(status[1]) if status else 0) from exc

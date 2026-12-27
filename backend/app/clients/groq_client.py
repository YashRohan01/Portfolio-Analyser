"""Groq's hosted models: Whisper for speech, and a chat model that finds the details in the words."""

from pydantic import BaseModel

from app.clients.model_errors import odd_answer, send
from app.core.config import settings
from app.schemas.voice import Heard

NAME = "Groq"
SILENT = 0.6  # how sure Whisper has to be that nobody spoke


def transcribe(audio: bytes, timeout: float) -> str:
    response = send(
        f"{settings.GROQ_BASE_URL}/audio/transcriptions",
        key=settings.GROQ_API_KEY.get_secret_value(),
        files={"file": ("speech.wav", audio, "audio/wav")},
        data={
            "model": settings.GROQ_SPEECH_MODEL,
            "language": "en",
            "temperature": "0",
            "response_format": "verbose_json",
        },
        timeout=timeout,
    )
    try:
        answer = response.json()
        # Whisper makes up words such as "Thank you." for silence, but says that it was silence
        parts = answer.get("segments") or []
        if parts and all(part["no_speech_prob"] > SILENT for part in parts):
            return ""
        return str(answer["text"] or "").strip()
    except (AttributeError, KeyError, TypeError, ValueError) as exc:
        raise odd_answer() from exc


def extract[Form: BaseModel](instructions: str, words: str, timeout: float, form: type[Form] = Heard) -> Form:
    """The details in the words, in one request."""
    response = send(
        f"{settings.GROQ_BASE_URL}/chat/completions",
        key=settings.GROQ_API_KEY.get_secret_value(),
        json={
            "model": settings.GROQ_CHAT_MODEL,
            "messages": [{"role": "system", "content": instructions}, {"role": "user", "content": words}],
            "temperature": 0,
            "max_completion_tokens": 1024 if form is Heard else 4096,  # it thinks briefly before it answers
            "reasoning_effort": "low",
            "include_reasoning": False,
            "response_format": {
                "type": "json_schema",
                "json_schema": {"name": "transaction", "schema": form.model_json_schema(), "strict": True},
            },
        },
        timeout=timeout,
    )
    try:
        return form.model_validate_json(response.json()["choices"][0]["message"]["content"])
    except (KeyError, IndexError, TypeError, ValueError) as exc:
        raise odd_answer() from exc

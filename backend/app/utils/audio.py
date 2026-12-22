"""Checks a recording before it goes anywhere: 16-bit mono WAV at 16 kHz, which is what the app records."""

import io
import wave

from app.core.errors import InvalidRequest

RATE = 16_000
BYTES_PER_SECOND = RATE * 2
SLACK_SECONDS = 1  # stopping a recording takes a moment


def largest(max_seconds: int) -> int:
    """The most bytes a recording can have, with room for its header."""
    return (max_seconds + SLACK_SECONDS) * BYTES_PER_SECOND + 4096


def check_recording(audio: bytes, max_seconds: int) -> None:
    if len(audio) > largest(max_seconds):
        raise InvalidRequest(f"The recording is too long. Keep it under {max_seconds} seconds.")
    try:
        with wave.open(io.BytesIO(audio)) as recording:
            shape = (recording.getnchannels(), recording.getsampwidth(), recording.getframerate())
            size = len(recording.readframes(recording.getnframes()))
    except (wave.Error, EOFError, ValueError) as exc:
        raise InvalidRequest("That is not a recording. Press the microphone and speak.") from exc
    if shape != (1, 2, RATE):
        raise InvalidRequest("The recording has the wrong format. Reload the page and try again.")
    if size < BYTES_PER_SECOND // 4:
        raise InvalidRequest("The recording is too short. Press the microphone, speak, then stop.")

"""Google client settings: from the environment, or from the file Google lets you download."""

import json

import pytest

from app.core.config import Settings


@pytest.fixture
def settings(tmp_path):
    def make(**values):
        return Settings(
            _env_file=None, GOOGLE_CLIENT_DIR=tmp_path, **{"GOOGLE_CLIENT_ID": "", "GOOGLE_CLIENT_SECRET": "", **values}
        )

    return make


def test_no_client_hides_google(settings):
    assert not settings().google_enabled


def test_reads_the_downloaded_client_file(settings, tmp_path):
    (tmp_path / "a.json").write_text('{"installed": {}}')
    (tmp_path / "b.json").write_text("not json")
    (tmp_path / "c.json").write_text(json.dumps({"web": {"client_id": "id", "client_secret": "hidden"}}))
    found = settings()
    assert found.google_enabled
    assert (found.GOOGLE_CLIENT_ID, found.GOOGLE_CLIENT_SECRET.get_secret_value()) == ("id", "hidden")
    assert "hidden" not in repr(found)


def test_the_environment_wins_over_the_file(settings, tmp_path):
    (tmp_path / "c.json").write_text(json.dumps({"web": {"client_id": "id", "client_secret": "hidden"}}))
    assert settings(GOOGLE_CLIENT_ID="mine", GOOGLE_CLIENT_SECRET="own").GOOGLE_CLIENT_ID == "mine"

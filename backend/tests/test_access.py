"""Every endpoint needs a login unless it is on this short list."""

import pytest
from fastapi.testclient import TestClient

from app.main import app

OPEN = {
    ("GET", "/health"),
    ("GET", "/ready"),
    ("GET", "/auth/config"),
    ("POST", "/auth/login"),
    ("POST", "/auth/refresh"),
    ("POST", "/auth/logout"),
    ("POST", "/auth/app/login"),
    ("POST", "/auth/app/refresh"),
    ("POST", "/auth/app/logout"),
    ("POST", "/auth/confirm-email"),
    ("GET", "/auth/app/google"),
    ("POST", "/auth/app/google"),
    ("POST", "/auth/app/google/link"),
    ("GET", "/auth/google/login"),
    ("GET", "/auth/google/callback"),
    ("POST", "/auth/google/link"),
    ("POST", "/users/create-new-user"),
}


def endpoints():
    """Read from the API description, so a new endpoint is covered the moment it exists."""
    return sorted((method.upper(), path) for path, methods in app.openapi()["paths"].items() for method in methods)


def test_the_open_list_has_no_stale_entries():
    assert set(endpoints()) >= OPEN


@pytest.mark.parametrize(("method", "path"), [e for e in endpoints() if e not in OPEN])
def test_endpoint_refuses_requests_without_a_login(method, path):
    url = path
    while "{" in url:
        url = url[: url.index("{")] + "1" + url[url.index("}") + 1 :]
    assert TestClient(app).request(method, url).status_code == 401


def test_health(client):
    assert client.get("/health").json() == {"status": "ok"}

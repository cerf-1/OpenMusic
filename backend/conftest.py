"""Start every test with fresh per-process request admission state."""
import pytest


@pytest.fixture(autouse=True)
def reset_request_quotas(monkeypatch):
    from app import app

    monkeypatch.setattr(app, 'middleware_stack', None)

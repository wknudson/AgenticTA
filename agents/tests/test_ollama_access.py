"""The team's shared model sits behind an auth proxy: a remote OLLAMA_BASE_URL without
OLLAMA_API_KEY must fail before a run starts (not as a 401 after paid planner calls)."""
from __future__ import annotations

import pytest

from app.shared import settings
from app.shared.agent_router import require_models
from app.shared.llm import MissingApiKey


@pytest.fixture
def env(monkeypatch):
    def set_env(**values):
        for name in ("OLLAMA_BASE_URL", "OLLAMA_API_KEY"):
            monkeypatch.delenv(name, raising=False)
        for name, value in values.items():
            monkeypatch.setenv(name, value)
        settings.agent_env.cache_clear()
    yield set_env
    settings.agent_env.cache_clear()


def test_local_ollama_needs_nothing(env):
    env()
    assert settings.ollama_problem("misconceptions") is None
    env(OLLAMA_BASE_URL="http://localhost:11434")
    assert settings.has_provider_key("misconceptions", "ollama")


def test_remote_ollama_needs_the_key(env):
    env(OLLAMA_BASE_URL="https://models.example.test")
    problem = settings.ollama_problem("misconceptions")
    assert problem and "OLLAMA_API_KEY" in problem
    assert not settings.has_provider_key("misconceptions", "ollama")
    with pytest.raises(MissingApiKey) as err:
        require_models("misconceptions", "local")
    assert "OLLAMA_API_KEY" in str(err.value) and "MODEL_" in str(err.value)
    env(OLLAMA_BASE_URL="https://models.example.test", OLLAMA_API_KEY="test-key")
    assert settings.has_provider_key("misconceptions", "ollama")
    require_models("misconceptions", "local")

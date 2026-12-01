"""Every test session gets a throwaway copy of the database (Express schema + seed)."""
from __future__ import annotations

import os
import sqlite3
import tempfile
from pathlib import Path

import pytest
from fastapi import Request, HTTPException

REPO_ROOT = Path(__file__).resolve().parents[2]
_tmp = Path(tempfile.mkdtemp(prefix="agenticta-test-"))
os.environ["SQLITE_DB_PATH"] = str(_tmp / "test.sqlite")
os.environ["LANGSMITH_TRACING"] = "false"  # tests never send traces
# Ignore everyone's real agents/app/agents/<agent>/.env files; tests write their own here.
os.environ["AGENTICTA_AGENT_ENV_DIR"] = str(_tmp / "agent-env")
# ...and never fall back to real keys from the project .env (empty string = "not set").
for _var in ("OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GOOGLE_API_KEY"):
    os.environ[_var] = ""
# Offline, deterministic embeddings (hashing, not semantic) so search plumbing is testable.
os.environ["AGENTICTA_EMBEDDINGS"] = "fake"
# Fake embeddings aren't semantic, so the real similarity cutoff (config.yaml) would drop everything.
os.environ["AGENTICTA_MIN_SIMILARITY"] = "0"
# No background AI-queue thread: tests drive ai_queue.process_pending() themselves.
os.environ["AGENTICTA_AI_QUEUE_WORKER"] = "0"

_conn = sqlite3.connect(os.environ["SQLITE_DB_PATH"])
for name in ("schema.sql", "seed.sql"):
    _conn.executescript((REPO_ROOT / "backend" / "db" / name).read_text(encoding="utf-8"))
# seed.sql no longer has assignments (check-ins are the only kind now). Many tests still use the
# old demo rows as generic assignment fixtures (ids 1-12, mode = 'graded'), so insert them here.
_conn.executescript((Path(__file__).parent / "fixtures" / "legacy_assignments.sql").read_text(encoding="utf-8"))
_conn.commit()
_conn.close()


@pytest.fixture(scope="session")
def client():
    from fastapi.testclient import TestClient

    from app.main import app
    from app.shared.auth import Actor, authenticate

    # Most existing tests exercise workflows across classes. Security tests replace
    # this identity dependency; authorization itself is never bypassed.
    def test_identity(request: Request):
        from app.shared.student_auth import verify_student_token, InvalidToken
        authorization = request.headers.get("authorization")
        if authorization:
            scheme, _, token = authorization.partition(" ")
            try:
                if scheme.lower() != "bearer":
                    raise InvalidToken("Missing bearer scheme")
                return Actor("student", verify_student_token(token))
            except InvalidToken as exc:
                raise HTTPException(401, "Invalid test session") from exc
        return Actor("admin", 1)

    app.dependency_overrides[authenticate] = test_identity
    try:
        with TestClient(app) as c:
            yield c
    finally:
        app.dependency_overrides.pop(authenticate, None)

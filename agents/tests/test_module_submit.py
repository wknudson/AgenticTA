"""No empty modules: publish() refuses an empty or undated package, draft-empty files no
approval, and POST /unit-package/{id}/submit files the one publish_unit_package approval only
when the package is ready (auth resolves the package's class from the path)."""
from __future__ import annotations

import json
from datetime import date, timedelta

import pytest

from app.agents.games import package as pkg
from app.main import app
from app.shared.auth import Actor, authenticate
from app.shared.db import connect

BIO = 3  # teacher 3's class
LESSON = date(2099, 3, 4)  # a Wednesday, far in the future


def _draft(client, title="Submit test") -> int:
    r = client.post("/agents/games/modules/draft-empty", json={"class_id": BIO, "title": title})
    assert r.status_code == 200, r.text
    return r.json()["package_id"]


def _pending(package_id: int) -> list[dict]:
    with connect() as conn:
        return [dict(r) for r in conn.execute(
            "SELECT * FROM approvals WHERE agent = 'games' AND action_name = 'publish_unit_package' "
            "AND json_extract(action_args, '$.package_id') = ? AND status = 'pending'", (package_id,))]


def _fill(client, package_id: int, *, dates: bool = True) -> None:
    body: dict = {"questions": [{"text": "Why do cells need a membrane?", "kind": "explain",
                                 "answer": "To control what goes in and out.",
                                 "rubric": "Mentions controlling what enters and leaves."}]}
    if dates:
        body["settings"] = {"lesson_date": LESSON.isoformat(), "due_date": (LESSON - timedelta(days=1)).isoformat()}
    r = client.patch(f"/agents/games/unit-package/{package_id}", json=body)
    assert r.status_code == 200, r.text


def test_publish_refuses_empty_and_undated_packages(client):
    pid = _draft(client)
    with pytest.raises(ValueError, match="question or game item") as exc:
        pkg.publish(pid)
    assert len(exc.value.missing) == 3  # no content, no lesson date, no due date
    _fill(client, pid, dates=False)
    with pytest.raises(pkg.NotReadyToPublish, match="lesson date") as exc:
        pkg.publish(pid)
    assert all("question" not in m for m in exc.value.missing)
    assert pkg.get_package(pid)["status"] == "draft", "nothing was published"


def test_publish_problems_rules():
    dated = {"lesson_date": "2099-03-04", "due_date": "2099-03-03T23:59:00.000Z"}
    assert pkg.publish_problems(dated, [], 0) == ["Add at least one check-in question or game item."]
    assert pkg.publish_problems(dated, [], 4) == []  # games only is fine
    assert pkg.publish_problems(dated, [{"kind": "explain"}], 0) == []
    assert pkg.publish_problems({}, [{"kind": "explain"}], 0) == ["Set the lesson date.", "Set the due date."]


def test_module_title_updates_game_headings_before_and_at_publication(client):
    pid = _draft(client)
    _fill(client, pid)
    title = 'Negative Constant Factor Signs'
    result = client.patch(f'/agents/games/unit-package/{pid}', json={'settings': {'title': title}})
    assert result.status_code == 200, result.text
    package = pkg.get_package(pid)
    assert all(a['title'] == f"{title} {pkg.KIND_TITLES[a['kind']]}" for a in package['activities'])
    # Publication also repairs headings from packages created before rename synchronization.
    with connect() as conn:
        conn.execute("UPDATE study_activities SET title = 'Untitled module' WHERE package_id = ?", (pid,))
    pkg.publish(pid)
    assert all(a['title'] == f"{title} {pkg.KIND_TITLES[a['kind']]}" for a in pkg.get_package(pid)['activities'])


def test_draft_empty_files_no_approval_and_submit_validates(client):
    pid = _draft(client)
    assert _pending(pid) == []

    r = client.post(f"/agents/games/unit-package/{pid}/submit")
    assert r.status_code == 422
    detail = r.json()["detail"]
    assert detail["missing"] == ["Add at least one check-in question or game item.", "Set the lesson date.",
                                 "Set the due date."]
    assert _pending(pid) == [], "an invalid package files nothing"

    _fill(client, pid)
    r = client.post(f"/agents/games/unit-package/{pid}/submit")
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["status"] == "waiting_for_approval" and len(out["approval_groups"]) == 1
    rows = _pending(pid)
    assert len(rows) == 1
    assert json.loads(rows[0]["action_args"]) == {"class_id": BIO, "package_id": pid}

    again = client.post(f"/agents/games/unit-package/{pid}/submit")
    assert again.status_code == 409 and "waiting for approval" in again.json()["detail"]

    res = client.post(f"/agents/approvals/{rows[0]['approval_id']}/decide", json={"type": "reject"})
    assert res.status_code == 200, res.text
    assert client.post(f"/agents/games/unit-package/{pid}/submit").status_code == 409, "rejected: not a draft"


def test_submit_unknown_package_is_404(client):
    assert client.post("/agents/games/unit-package/999999/submit").status_code == 404


def test_approval_of_a_package_emptied_after_submit_stays_pending(client):
    """The package is emptied while its approval waits: approving fails inside publish(), and the
    existing ResumeFailed(still_waiting=True) path puts the approval back to pending."""
    pid = _draft(client, "Emptied later")
    _fill(client, pid)
    assert client.post(f"/agents/games/unit-package/{pid}/submit").status_code == 200
    with connect() as conn:
        conn.execute("UPDATE unit_packages SET questions_json = '[]' WHERE package_id = ?", (pid,))
    row = _pending(pid)[0]
    r = client.post(f"/agents/approvals/{row['approval_id']}/decide", json={"type": "approve"})
    assert r.status_code == 503, r.text
    assert "still pending" in r.json()["detail"] and "question or game item" in r.json()["detail"]
    assert len(_pending(pid)) == 1, "the approval went back to pending"
    assert pkg.get_package(pid)["status"] == "draft"


def test_submit_respects_class_ownership(client):
    pid = _draft(client, "Auth check")
    previous = app.dependency_overrides[authenticate]
    try:
        app.dependency_overrides[authenticate] = lambda: Actor("teacher", 1)  # not BIO's teacher
        assert client.post(f"/agents/games/unit-package/{pid}/submit").status_code == 403
        app.dependency_overrides[authenticate] = lambda: Actor("student", 1)
        assert client.post(f"/agents/games/unit-package/{pid}/submit").status_code == 403
        app.dependency_overrides[authenticate] = lambda: Actor("teacher", 3)  # the owner
        assert client.post(f"/agents/games/unit-package/{pid}/submit").status_code == 422
    finally:
        app.dependency_overrides[authenticate] = previous

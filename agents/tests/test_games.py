"""Offline regressions for game authoring, review, and publication."""
import pytest

from app.agents.games import agent
from app.shared import approvals
from app.shared.db import connect


def create(client, kind="flashcards"):
    response = client.post("/agents/games/activities/offline", json={
        "class_id": 1, "topic": "Cells", "kind": kind,
        "items": [{"front": "DNA is stored in the ___", "back": "nucleus"},
                  {"front": "___ build proteins", "back": "Ribosomes"}],
    })
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "waiting_for_approval"
    return approvals.list_approvals(class_id=1, agent="games")[0]


def test_manual_creation_never_searches_or_calls_models(client, monkeypatch):
    def forbidden(*args, **kwargs):
        pytest.fail("Manual games must not search or call a model")
    monkeypatch.setattr(agent.library, "search", forbidden)
    monkeypatch.setattr(agent, "get_model", forbidden)
    row = create(client)
    with connect() as conn:
        status = conn.execute("SELECT status FROM study_activities WHERE activity_id = ?",
                              (row["action_args"]["activity_id"],)).fetchone()[0]
    assert status == "draft"
    result = approvals.decide(row["approval_id"], "approve")
    assert result["result"]["status"] == "done"
    with connect() as conn:
        assert conn.execute("SELECT status FROM study_activities WHERE activity_id = ?",
                            (row["action_args"]["activity_id"],)).fetchone()[0] == "published"


def test_demo_search_is_keyword_only(monkeypatch):
    calls = []
    def search(*args, **kwargs):
        calls.append(kwargs)
        return []
    monkeypatch.setattr(agent.library, "search", search)
    agent.retrieve({"topic": "Cells", "class_id": 1, "offline": True})
    assert calls == [{"k": 6, "mode": "keyword"}]


@pytest.mark.parametrize("changes", [
    {"items": []}, {"items": [None]}, {"items": [{"front": " ", "back": "x"}]},
    {"items": [{"front": "Prompt", "back": 42}]}, {"title": " "}, {"activity_id": -1},
])
def test_invalid_edit_keeps_approval_pending(client, changes):
    row = create(client)
    with pytest.raises(ValueError):
        approvals.decide(row["approval_id"], "edit", edited_args={**row["action_args"], **changes})
    assert approvals.get(row["approval_id"])["status"] == "pending"
    result = approvals.decide(row["approval_id"], "approve")
    assert result["result"]["status"] == "done"


def test_fill_in_edit_requires_blank(client):
    row = create(client, "fill_in")
    with pytest.raises(ValueError, match="blank"):
        approvals.decide(row["approval_id"], "edit", edited_args={
            "items": [{"front": "No blank", "back": "nucleus"}],
        })
    assert approvals.get(row["approval_id"])["status"] == "pending"
    approvals.decide(row["approval_id"], "reject")


@pytest.mark.parametrize("topic", ["", "   ", "x" * 161])
def test_invalid_topics_rejected(client, topic):
    response = client.post("/agents/games/activities/offline", json={
        "class_id": 1, "topic": topic,
        "items": [{"front": "a", "back": "b"}, {"front": "c", "back": "d"}],
    })
    assert response.status_code == 422


def test_missing_material_does_not_call_model(monkeypatch):
    monkeypatch.setattr(agent.library, "search", lambda *args, **kwargs: [])
    with pytest.raises(agent.NoCourseMaterial):
        agent.retrieve({"topic": "Unknown", "class_id": 1})


def test_student_game_results_groups_by_student_not_by_item(client):
    """GET /students/{id}/results: per-activity mastery/accuracy for ONE student (Class
    workspace's student profile), not the per-item-across-all-students shape of the
    teacher insights endpoint."""
    row = create(client)
    activity_id = row["action_args"]["activity_id"]
    approvals.decide(row["approval_id"], "approve")

    with connect() as conn:
        conn.execute(
            "INSERT INTO study_activity_responses (activity_id, student_id, item_index, is_correct) "
            "VALUES (?, 1, 0, 1)", (activity_id,))
        conn.execute(
            "INSERT INTO study_activity_responses (activity_id, student_id, item_index, is_correct) "
            "VALUES (?, 1, 1, 0)", (activity_id,))
        # A different student's answers must not leak into student 1's results.
        conn.execute(
            "INSERT INTO study_activity_responses (activity_id, student_id, item_index, is_correct) "
            "VALUES (?, 2, 0, 1)", (activity_id,))
        conn.execute(
            "INSERT INTO game_scores (student_id, assignment_id, points, current_streak, best_streak, answers) "
            "VALUES (1, 1, 30, 2, 3, 3)")

    response = client.get("/agents/games/students/1/results?class_id=1")
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["student_id"] == 1
    assert data["class_id"] == 1
    assert len(data["activities"]) == 1
    a = data["activities"][0]
    assert a["activity_id"] == activity_id
    assert a["items_total"] == 2
    assert a["items_answered"] == 2
    assert a["items_mastered"] == 1
    assert a["items_missed"] == 1
    assert a["accuracy"] == 0.5

    assert len(data["scores"]) == 1
    s = data["scores"][0]
    assert s["assignment_id"] == 1
    assert s["points"] == 30
    assert s["best_streak"] == 3


def test_student_game_results_unit_and_date_filters_exclude_everything(client):
    row = create(client)
    activity_id = row["action_args"]["activity_id"]
    approvals.decide(row["approval_id"], "approve")
    with connect() as conn:
        conn.execute(
            "INSERT INTO study_activity_responses (activity_id, student_id, item_index, is_correct) "
            "VALUES (?, 1, 0, 1)", (activity_id,))

    # Wrong unit: filtered out entirely.
    wrong_unit = client.get("/agents/games/students/1/results?class_id=1&unit=Nonexistent+Unit")
    assert wrong_unit.status_code == 200
    assert wrong_unit.json()["activities"] == []

    # Date range entirely before the response: filtered out.
    too_early = client.get("/agents/games/students/1/results?class_id=1&end_date=2000-01-01")
    assert too_early.status_code == 200
    assert too_early.json()["activities"] == []


def test_student_game_results_404s(client):
    assert client.get("/agents/games/students/999999/results?class_id=1").status_code == 404
    assert client.get("/agents/games/students/1/results?class_id=999999").status_code == 404


def test_model_review_cannot_accept_fill_in_without_blank(monkeypatch):
    verdict = agent.ReviewVerdicts(verdicts=[agent.ItemVerdict(item_index=0, supported=True, clear=True)])
    class Model:
        def with_structured_output(self, schema):
            return self
        def invoke(self, prompt):
            return verdict
    monkeypatch.setattr(agent, "get_model", lambda *args, **kwargs: Model())
    result = agent.review({"kind": "fill_in", "items": [
        {"front": "No blank", "back": "nucleus", "_provenance_ok": True},
    ], "sources": []})
    assert result["review"][0]["ok"] is False
    assert "blank" in result["review"][0]["feedback"]

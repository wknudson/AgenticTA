import json

import pytest

from app.agents.misconceptions import game_evidence, pipeline
from app.shared.db import connect


@pytest.fixture
def activity(client):
    with connect() as conn:
        activity_id = conn.execute("""INSERT INTO study_activities (class_id, kind, title, items_json, status)
            VALUES (1, 'matching', 'Evidence regression', ?, 'published')""", (json.dumps([
                {'front': 'First evidence prompt', 'back': 'a', 'concept': 'Evidence regression'},
                {'front': 'Second evidence prompt', 'back': 'b', 'concept': 'Evidence regression'},
                {'front': 'Third evidence prompt', 'back': 'c', 'concept': 'Evidence regression'},
            ]),)).lastrowid
    yield activity_id
    with connect() as conn:
        conn.execute('DELETE FROM study_activities WHERE activity_id = ?', (activity_id,))
        conn.execute("DELETE FROM misconception_insights WHERE topic = 'Practice review: Evidence regression'")


def answer(activity_id, student_id, item_index=0, correct=0):
    with connect() as conn:
        conn.execute("""INSERT INTO study_activity_responses (activity_id, student_id, item_index, is_correct)
            VALUES (?, ?, ?, ?) ON CONFLICT(activity_id, student_id, item_index) DO UPDATE SET is_correct=excluded.is_correct""",
            (activity_id, student_id, item_index, correct))


def mine(signals):
    return [s for s in signals if s['topic'] == 'Practice review: Evidence regression']


def test_replays_and_single_student_do_not_inflate_evidence(activity):
    for _ in range(5):
        answer(activity, 1)
    answer(activity, 1, 1)
    answer(activity, 1, 2)
    assert mine(game_evidence.collect(1)) == []


def test_low_error_rate_does_not_create_a_signal(activity):
    for student_id in (1, 2, 3):
        answer(activity, student_id)
        answer(activity, student_id, 1, correct=1)
        answer(activity, student_id, 2, correct=1)
    assert mine(game_evidence.collect(1)) == []


def test_multiple_learners_produce_redacted_stable_insights_and_resolve(activity):
    answer(activity, 1)
    answer(activity, 1, 1)
    answer(activity, 2)
    first = mine(game_evidence.refresh(1))
    assert len(first) == 1 and first[0]['evidence_count'] == 3
    assert first[0]['suggestion']['supporting_student_count'] == 2
    assert 'student_id' not in json.dumps(first)
    game_evidence.refresh(1)
    with connect() as conn:
        rows = conn.execute("SELECT * FROM misconception_insights WHERE topic = 'Practice review: Evidence regression'").fetchall()
    assert len(rows) == 1
    answer(activity, 2, correct=1)
    assert mine(game_evidence.refresh(1)) == []
    with connect() as conn:
        assert conn.execute('SELECT status FROM misconception_insights WHERE insight_id = ?', (rows[0]['insight_id'],)).fetchone()[0] == 'resolved'


def test_course_games_do_not_leak_into_assignment_or_other_class(activity):
    for student_id in (1, 2, 3):
        answer(activity, student_id)
    assert mine(game_evidence.collect(1, 1)) == []
    assert mine(game_evidence.collect(2)) == []
    with connect() as conn:
        conn.execute("UPDATE study_activities SET status='draft' WHERE activity_id=?", (activity,))
    assert mine(game_evidence.collect(1)) == []


def test_flashcard_signals_remain_self_assessments(client, activity, monkeypatch):
    with connect() as conn:
        conn.execute("UPDATE study_activities SET kind='flashcards' WHERE activity_id=?", (activity,))
    for student_id in (1, 2, 3):
        answer(activity, student_id)
    monkeypatch.setattr(pipeline, 'get_model', lambda *args, **kwargs: pytest.fail('Game analysis must not call a model'))
    response = client.post('/agents/misconceptions/games/analyze?class_id=1')
    assert response.status_code == 200
    signal = mine(response.json()['signals'])[0]
    assert 'self-reported' in signal['suggestion']['explanation']

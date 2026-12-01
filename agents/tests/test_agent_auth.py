import json

import httpx
import pytest

from app.main import app
from app.shared import approvals
from app.shared.auth import Actor, authenticate
from app.shared.db import connect


@pytest.fixture
def identity(client):
    previous = app.dependency_overrides[authenticate]
    def use(role, user_id):
        app.dependency_overrides[authenticate] = lambda: Actor(role, user_id)
    yield use
    app.dependency_overrides[authenticate] = previous


def test_missing_token_is_rejected_before_agent_runs(client, identity):
    app.dependency_overrides.pop(authenticate)
    for path in ['/agents/games/demo?class_id=1', '/agents/misconceptions/run?class_id=1']:
        assert client.post(path).status_code == 401
    assert client.get('/agents/approvals?class_id=1').status_code == 401


def test_teacher_cannot_read_or_create_in_another_class(client, identity):
    identity('teacher', 1)
    assert client.get('/agents/games/activities?class_id=1').status_code == 200
    assert client.get('/agents/games/activities?class_id=1', headers={'Content-Type': 'application/json'}).status_code == 200
    assert client.get('/agents/games/activities?class_id=2').status_code == 403
    assert client.post('/agents/games/demo?class_id=2').status_code == 403
    assert client.get('/agents/approvals').status_code == 403
    assert client.post('/agents/filing/ai-queue/run').status_code == 403
    assert client.post('/agents/games/activities/offline?class_id=1', json={
        'class_id': 2, 'topic': 'Mismatch', 'items': [{'front': 'a', 'back': 'b'}, {'front': 'c', 'back': 'd'}],
    }).status_code == 403
    assert client.post('/agents/filing/upload', data={'class_id': '2'}, files={'files': ('test.txt', b'data')}).status_code == 403


def test_student_can_read_only_published_enrolled_calendar(client, identity):
    identity('student', 1)
    assert client.get('/agents/scheduler/events?class_id=1&status=published').status_code == 200
    assert client.get('/agents/scheduler/calendar.ics?class_id=1').status_code == 200
    assert client.get('/agents/scheduler/events?class_id=1').status_code == 403
    assert client.get('/agents/scheduler/events?class_id=3&status=published').status_code == 403
    assert client.get('/agents/misconceptions/insights?class_id=1').status_code == 403
    assert client.post('/agents/games/demo?class_id=1').status_code == 403


def test_approval_cannot_spoof_role_identity_or_target(client, identity):
    group = approvals.create_group('auth-fixture', 1, None, [{
        'name': 'publish_activity', 'args': {'class_id': 1},
    }])
    with connect() as conn:
        row = conn.execute('SELECT approval_id FROM approvals WHERE group_id = ?', (group,)).fetchone()
    approval_id = row['approval_id']
    url = f'/agents/approvals/{approval_id}/decide'
    identity('teacher', 2)
    assert client.post(url, json={'type': 'approve', 'role': 'admin'}).status_code == 403
    identity('teacher', 1)
    assert client.post(url, json={'type': 'edit', 'edited_args': {'class_id': 2}}).status_code == 403
    with connect() as conn:
        conn.execute("UPDATE approvals SET required_role = 'admin' WHERE approval_id = ?", (approval_id,))
    assert client.post(url, json={'type': 'approve', 'role': 'admin'}).status_code == 403
    identity('admin', 1)
    assert client.post(url, json={'type': 'approve', 'decided_by': 'someone-else'}).status_code == 200
    assert approvals.get(approval_id)['decided_by'] == 'admin:1'


def test_checkin_routes_use_verified_identity_and_class_ownership(client, identity):
    from tests.checkin_fixtures import ENROLLED, NOT_ENROLLED, make_checkin

    checkin = make_checkin()
    assignment_id = checkin.assignment_id
    identity('student', ENROLLED[0])
    assert client.get(f'/agents/games/practice/{assignment_id}').status_code == 200
    assert client.get('/agents/scheduler/term?class_id=3').status_code == 200
    assert client.get(f'/agents/tutor/checkin/{assignment_id}/settings').status_code == 403
    assert client.patch(f'/agents/tutor/checkin/{assignment_id}/settings', json={}).status_code == 403
    identity('student', NOT_ENROLLED)
    assert client.get(f'/agents/games/practice/{assignment_id}').status_code == 403
    identity('teacher', 1)
    assert client.get(f'/agents/tutor/checkin/{assignment_id}/settings').status_code == 403
    with connect() as conn:
        owner = conn.execute('SELECT teacher_id FROM classes WHERE class_id = 3').fetchone()['teacher_id']
    identity('teacher', owner)
    assert client.get(f'/agents/tutor/checkin/{assignment_id}/settings').status_code == 200


def test_resource_id_and_unscoped_approval_reads_do_not_leak(client, identity):
    group = approvals.create_group('auth-fixture', None, None, [{'name': 'test_global', 'args': {}}])
    identity('teacher', 1)
    rows = client.get('/agents/approvals?class_id=1').json()['approvals']
    assert all(row['group_id'] != group for row in rows)
    with connect() as conn:
        foreign = conn.execute("SELECT file_id FROM library_files WHERE class_id = 2 LIMIT 1").fetchone()
    if foreign:
        assert client.get(f"/agents/filing/files/{foreign['file_id']}").status_code == 403


def test_auth_verification_fails_closed(client, identity, monkeypatch):
    app.dependency_overrides.pop(authenticate)
    real_client = httpx.AsyncClient
    def fake_client(**kwargs):
        return real_client(transport=httpx.MockTransport(lambda request: httpx.Response(503)), **kwargs)
    monkeypatch.setattr('app.shared.auth.httpx.AsyncClient', fake_client)
    response = client.get('/agents/health', headers={'Authorization': 'Bearer test-token'})
    assert response.status_code == 503

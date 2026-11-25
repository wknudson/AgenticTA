from types import SimpleNamespace

import pytest
from langchain_core.messages import AIMessage

from app.shared import approvals
from app.shared.db import connect
from app.shared.guardrails import BlockedActionsMiddleware
from app.shared.scope import class_scope


def test_tool_scope_blocks_model_selected_foreign_resources(client):
    with connect() as conn:
        foreign = conn.execute("SELECT assignment_id FROM assignments WHERE class_id = 2 LIMIT 1").fetchone()[0]
    middleware = BlockedActionsMiddleware()
    called = []
    for args in ({"class_id": 2}, {"assignment_id": foreign}, {"file_id": 999999}):
        request = SimpleNamespace(tool_call={"id": "test", "name": "read_file", "args": args})
        with class_scope(1):
            result = middleware.wrap_tool_call(request, lambda r: called.append(r))
        assert result.status == "error"
    assert called == []
    with class_scope(1):
        request = SimpleNamespace(tool_call={"id": "test", "name": "search_library", "args": {"class_id": 1}})
        middleware.wrap_tool_call(request, lambda r: called.append(r))
    assert len(called) == 1


def test_cross_class_approval_stays_pending_and_can_be_rejected(client):
    group = approvals.create_group("scope-test", 1, None, [
        {"name": "publish_calendar", "args": {"class_id": 2, "event_ids": []}},
    ])
    row = next(r for r in approvals.list_approvals(class_id=1) if r["group_id"] == group)
    with pytest.raises(PermissionError):
        approvals.decide(row["approval_id"], "approve")
    assert approvals.get(row["approval_id"])["status"] == "pending"
    approvals.decide(row["approval_id"], "reject")
    assert approvals.get(row["approval_id"])["status"] == "rejected"


def test_scope_propagates_through_real_graph_tools(client):
    from app.agents.materials.agent import runner, build_agent
    script = [AIMessage("", tool_calls=[{"name": "read_file", "args": {"file_id": 999999}, "id": "foreign"}]),
              AIMessage("Done")]
    result = runner.run({"messages": [("user", "Read another class.")]}, class_id=1, graph=build_agent(script=script))
    state = build_agent(script=script).get_state({"configurable": {"thread_id": result["thread_id"]}})
    messages = state.values["messages"]
    tool_result = next(m for m in messages if getattr(m, "type", "") == "tool")
    assert tool_result.status == "error"
    assert "outside this class" in tool_result.content

"""Materials-update agent: edit mechanics, guardrails, and the approval loop end to end.

Every integration test files the sample course into its OWN new class, so tests don't see
each other's drafts or applied versions.  Run: npm run test:agents
"""
from __future__ import annotations

import io
import uuid

import pytest
from langchain_core.messages import AIMessage

from app.agents.materials.agent import DemoPlanner, build_agent, runner
from app.agents.materials.documents import (apply_edits, check_revision, full_text, merge_chunks,
                                            shift_text_dates, side_by_side, split_exact)
from app.shared import library
from app.shared.db import connect

QUIZ_DATE, NEW_DATE = "2026-11-12", "2026-11-19"


# ---------------------------------------------------------------- pure helpers
def test_apply_edits_exact_whitespace_and_append():
    text = "Unit 3 quiz: Nov 12\nBring a pencil.\n\nLab   on   Friday."
    new, applied, failed = apply_edits(text, [
        {"find": "Unit 3 quiz: Nov 12", "replace": "Unit 3 quiz: Nov 19", "replace_all": False, "reason": "date"},
        {"find": "Lab on Friday.", "replace": "Lab on Monday.", "replace_all": False, "reason": "day"},
        {"find": "", "replace": "## Photosynthesis\nPlants make glucose.", "replace_all": False, "reason": "new"},
    ])
    assert not failed and len(applied) == 3
    assert "Nov 19" in new and "Lab on Monday." in new and new.rstrip().endswith("Plants make glucose.")
    assert "Bring a pencil." in new  # untouched text is untouched


def test_apply_edits_reports_missing_and_ambiguous_text():
    text = "Quiz Friday.\nQuiz Friday.\nReview day."
    new, applied, failed = apply_edits(text, [
        {"find": "Quiz Friday.", "replace": "Quiz Monday.", "replace_all": False, "reason": ""},
        {"find": "Not in the doc", "replace": "x", "replace_all": False, "reason": ""},
    ])
    assert new == text and not applied
    assert "appears 2 times" in failed[0]["error"] and "not found" in failed[1]["error"]
    new, applied, _ = apply_edits(text, [{"find": "Quiz Friday.", "replace": "Quiz Monday.", "replace_all": True, "reason": ""}])
    assert new.count("Quiz Monday.") == 2


def test_apply_edits_refuses_to_change_points():
    text = "Lab report (20 points), due Nov 12."
    new, applied, failed = apply_edits(text, [
        {"find": "Lab report (20 points), due Nov 12.", "replace": "Lab report (25 points), due Nov 19.",
         "replace_all": False, "reason": ""}])
    assert new == text and not applied and "point values" in failed[0]["error"]
    new, applied, _ = apply_edits(text, [
        {"find": "Lab report (20 points), due Nov 12.", "replace": "Lab report (20 points), due Nov 19.",
         "replace_all": False, "reason": ""}])
    assert applied and "Nov 19" in new


def test_split_exact_round_trips():
    text = ("line of text " * 30 + "\n") * 12
    chunks = split_exact(text, size=500)
    assert len(chunks) > 3 and "".join(chunks) == text


def test_merge_chunks_undoes_the_filing_overlap():
    from app.agents.filing.pipeline import split_text  # the real filing chunker (test-only import)

    text = "\n".join(f"Line {i}: the quick brown fox jumps over the lazy dog near the river bank." for i in range(80))
    chunks = split_text(text)
    assert len(chunks) > 3
    assert "".join(chunks) != text  # overlapping, so a plain join would repeat text
    assert merge_chunks([(None, c) for c in chunks]) == text


def test_shift_text_dates_keeps_each_style():
    text = "2026-11-12 | Unit 3 quiz\nQuiz on Nov 12 (Thursday).\nNovember 12: review.\nNov 1 stays."
    edits = shift_text_dates(text, [{"old": QUIZ_DATE, "new": NEW_DATE}])
    new, applied, failed = apply_edits(text, edits)
    assert not failed
    assert "2026-11-19 | Unit 3 quiz" in new and "Nov 19 (Thursday)" in new and "November 19: review." in new
    assert "Nov 1 stays." in new


def test_check_revision_flags_leftover_dates_and_big_deletions():
    warnings, errors = check_revision("Quiz 2026-11-12. Also Nov 12.", "Quiz 2026-11-19. Also Nov 12.",
                                      [{"old": QUIZ_DATE, "new": NEW_DATE}])
    assert any("still appears" in w for w in warnings) and not errors
    _, errors = check_revision("x" * 1000, "x" * 100, [])
    assert errors


def test_side_by_side_highlights_only_the_changed_words():
    diff = side_by_side("a\nQuiz on 2026-11-12 in room 4\nb", "a\nQuiz on 2026-11-19 in room 4\nb")
    assert diff["stats"] == {"changed": 1, "added": 0, "removed": 0}
    row = next(r for r in diff["rows"] if r["kind"] == "replace")
    assert [s["t"] for s in row["right"]["segs"] if s["c"]] == ["2026-11-19"]


# ---------------------------------------------------------------- end to end (offline)
def new_class(client, with_assignment: bool = True) -> int:
    with connect() as conn:
        class_id = conn.execute(
            "INSERT INTO classes (class_code, subject_id, teacher_id, class_name) VALUES (?, 3, 3, 'Bio test')",
            (uuid.uuid4().hex[:8].upper(),)).lastrowid
        if with_assignment:
            conn.execute("INSERT INTO assignments (class_id, assignment_name, type, max_points, due_date) "
                         "VALUES (?, 'Unit 3 Quiz', 'quiz', 30, '2026-11-12T23:59:00.000Z')", (class_id,))
    assert client.post("/agents/filing/demo", params={"class_id": class_id}).status_code == 200
    return class_id


def group_rows(client, class_id, out):
    assert out["status"] == "waiting_for_approval" and len(out["approval_groups"]) == 1
    rows = client.get("/agents/approvals", params={"class_id": class_id, "agent": "materials"}).json()["approvals"]
    return sorted([r for r in rows if r["group_id"] == out["approval_groups"][0]], key=lambda r: r["position"])


def decide(client, row, type_, **kw):
    res = client.post(f"/agents/approvals/{row['approval_id']}/decide", json={"type": type_, **kw})
    assert res.status_code == 200, res.text
    return res.json()


def file_name(file_id):
    with connect() as conn:
        return conn.execute("SELECT original_name FROM library_files WHERE file_id = ?", (file_id,)).fetchone()[0]


def orphan_draft(client):
    class_id = new_class(client)
    base_id = next(f.file_id for f in library.list_files(class_id) if 'Syllabus' in f.original_name)
    graph = build_agent(script=[
        AIMessage('', tool_calls=[{'name': 'draft_revision', 'id': 'draft-only', 'args': {
            'file_id': base_id, 'instructions': 'Move the quiz one week.',
            'date_changes': [{'old': QUIZ_DATE, 'new': NEW_DATE}],
        }}]),
        AIMessage('Saved a draft, without requesting publication.'),
    ])
    out = runner.run({'messages': [('user', 'Draft a change for review.')]}, class_id=class_id, graph=graph)
    detail = client.get(f"/agents/materials/runs/{out['thread_id']}?class_id={class_id}").json()
    rev = detail['revisions'][0]
    assert rev['status'] == 'draft' and rev['approval'] is None
    return class_id, out['thread_id'], rev


@pytest.mark.parametrize('decision', ['approve', 'reject'])
def test_submit_orphan_draft_requires_separate_decision_and_survives_restart(client, decision):
    class_id, thread_id, rev = orphan_draft(client)
    url = f"/agents/materials/revisions/{rev['draft_file_id']}/submit"
    result = client.post(url)
    assert result.status_code == 200, result.text
    assert result.json()['status'] == 'waiting_for_approval'
    assert library.get_file(rev['base_file_id']).status == 'filed'
    assert library.get_file(rev['draft_file_id']).status == 'draft'
    assert client.post(url).status_code == 409, 'a second submit must not duplicate the approval'
    rows = group_rows(client, class_id, result.json())
    assert len(rows) == 1 and rows[0]['action_args'] == {'draft_file_id': rev['draft_file_id']}
    runner._live_graphs.pop(thread_id, None)  # rebuild without model credentials
    decided = decide(client, rows[0], decision)
    assert decided['result']['status'] == 'done'
    detail = client.get(f'/agents/materials/runs/{thread_id}?class_id={class_id}').json()
    assert detail['revisions'][0]['status'] == ('applied' if decision == 'approve' else 'rejected')
    assert library.get_file(rev['base_file_id']).status == ('archived' if decision == 'approve' else 'filed')
    assert client.post(url).status_code == 409


def test_orphan_review_enforces_owner_and_rejects_stale_draft(client):
    from app.main import app
    from app.shared.auth import Actor, authenticate
    _, _, rev = orphan_draft(client)
    url = f"/agents/materials/revisions/{rev['draft_file_id']}/submit"
    previous = app.dependency_overrides[authenticate]
    try:
        app.dependency_overrides[authenticate] = lambda: Actor('teacher', 1)
        assert client.post(url).status_code == 403
    finally:
        app.dependency_overrides[authenticate] = previous
    with connect() as conn:
        conn.execute("UPDATE library_files SET status = 'archived' WHERE file_id = ?", (rev['base_file_id'],))
    assert client.post(url).status_code == 409


def test_demo_drafts_every_affected_file_in_one_approval_group(client):
    class_id = new_class(client)
    out = client.post("/agents/materials/demo", params={"class_id": class_id}).json()
    rows = group_rows(client, class_id, out)
    assert [r["action_name"] for r in rows].count("apply_revision") == 3
    assert [r["action_name"] for r in rows].count("update_assignment") == 1
    assert all(r["allowed_decisions"] == ["approve", "reject"] for r in rows if r["action_name"] == "apply_revision")
    assert "Unit 3 Quiz" in next(r["description"] for r in rows if r["action_name"] == "update_assignment")

    drafts = [r["action_args"]["draft_file_id"] for r in rows if r["action_name"] == "apply_revision"]
    with connect() as conn:
        statuses = {conn.execute("SELECT status FROM library_files WHERE file_id = ?", (d,)).fetchone()[0] for d in drafts}
    assert statuses == {"draft"}, "nothing is applied before the teacher decides"
    hits = library.search("Unit 3 quiz", class_id, 20, mode="keyword")
    assert hits and not {h.file_id for h in hits} & set(drafts), "drafts are invisible to search"
    names = {file_name(library.get_file(d).version_of) for d in drafts}
    assert names == {"Bio10_Syllabus_Fall2026.docx", "Course_Calendar_Fall2026.txt", "Unit3_Quiz_Cell_Energy.pdf"}


def test_rejected_revision_never_applies(client):
    class_id = new_class(client)
    out = client.post("/agents/materials/demo", params={"class_id": class_id}).json()
    rows = group_rows(client, class_id, out)
    revisions = [r for r in rows if r["action_name"] == "apply_revision"]
    rejected = next(r for r in revisions if "Calendar" in file_name(library.get_file(r["action_args"]["draft_file_id"]).version_of))
    for r in rows:
        if r is rejected:
            decide(client, r, "reject", message="Leave the calendar alone")
        else:
            last = decide(client, r, "approve")
    assert last["status"] == "resumed" and last["result"]["status"] == "done"

    draft_id = rejected["action_args"]["draft_file_id"]
    base_id = library.get_file(draft_id).version_of
    assert library.get_file(draft_id).status == "draft"
    assert library.get_file(base_id).status in ("filed", "needs_review"), "the original is still the current version"
    assert QUIZ_DATE in full_text(base_id)
    with connect() as conn:
        assert conn.execute("SELECT status FROM material_revisions WHERE draft_file_id = ?", (draft_id,)).fetchone()[0] == "rejected"
    for r in revisions:
        if r is not rejected:
            d = library.get_file(r["action_args"]["draft_file_id"])
            assert d.status == "filed" and library.get_file(d.version_of).status == "archived"
            assert NEW_DATE in full_text(d.file_id) and QUIZ_DATE not in full_text(d.file_id)
    detail = client.get(f"/agents/materials/runs/{out['thread_id']}", params={"class_id": class_id}).json()
    assert detail["status"] == "done" and "1 change(s) rejected" in detail["output"]


def test_teacher_edit_of_assignment_is_what_gets_applied(client):
    class_id = new_class(client)
    out = client.post("/agents/materials/demo", params={"class_id": class_id}).json()
    rows = group_rows(client, class_id, out)
    for r in rows:
        if r["action_name"] == "update_assignment":
            decide(client, r, "edit", edited_args={**r["action_args"], "due_date": "2026-11-20"})
        else:
            decide(client, r, "approve")
    with connect() as conn:
        due = conn.execute("SELECT due_date FROM assignments WHERE class_id = ? AND assignment_name = 'Unit 3 Quiz'",
                           (class_id,)).fetchone()[0]
    assert due == "2026-11-20T23:59:00.000Z", "time of day kept, teacher's date used"
    detail = client.get(f"/agents/materials/runs/{out['thread_id']}", params={"class_id": class_id}).json()
    change = detail["assignment_changes"][0]
    assert change["status"] == "edited" and change["before"]["due_date"].startswith(QUIZ_DATE)
    # The edited call's result has LangChain's "a human reviewer replaced this call" note in front of the JSON.
    step = next(s for s in detail["steps"] if s.get("tool") == "update_assignment")
    assert step["status"] == "done" and "2026-11-20" in step["result"] and "teacher's edit" in step["result"]
    assert "1 assignment(s) changed" in detail["output"]


def test_run_detail_shows_plan_steps_and_diffs(client):
    class_id = new_class(client)
    out = client.post("/agents/materials/demo", params={"class_id": class_id}).json()
    detail = client.get(f"/agents/materials/runs/{out['thread_id']}", params={"class_id": class_id}).json()
    assert detail["status"] == "waiting_for_approval" and detail["pending_approvals"] == 4
    tools = [s["tool"] for s in detail["steps"] if s["kind"] == "tool"]
    assert tools.count("draft_revision") == 3 and "shift_dates" in tools
    for rev in detail["revisions"]:
        assert rev["status"] == "draft" and rev["approval"]["status"] == "pending"
        assert rev["diff"]["stats"]["changed"] >= 1 and rev["editor"] == "offline"
    listed = client.get("/agents/materials/runs", params={"class_id": class_id}).json()["runs"]
    assert listed[0]["thread_id"] == out["thread_id"] and listed[0]["mode"] == "offline"


def test_revision_diff_endpoint_matches_the_run_detail_diff(client):
    class_id = new_class(client)
    out = client.post("/agents/materials/demo", params={"class_id": class_id}).json()
    detail = client.get(f"/agents/materials/runs/{out['thread_id']}", params={"class_id": class_id}).json()
    rev = detail["revisions"][0]
    with connect() as conn:
        revision_id = conn.execute("SELECT revision_id FROM material_revisions WHERE draft_file_id = ?",
                                   (rev["draft_file_id"],)).fetchone()[0]
    res = client.get(f"/agents/materials/revisions/{revision_id}/diff")
    assert res.status_code == 200
    body = res.json()
    assert body["revision_id"] == revision_id
    assert body["base_file_id"] == rev["base_file_id"] and body["draft_file_id"] == rev["draft_file_id"]
    assert body["rows"] == rev["diff"]["rows"] and body["stats"] == rev["diff"]["stats"]
    assert body["stats"]["changed"] >= 1
    assert client.get("/agents/materials/revisions/999999/diff").status_code == 404


def test_docx_download_keeps_the_teachers_formatting_and_revert_restores(client):
    import docx

    class_id = new_class(client, with_assignment=False)
    out = client.post("/agents/materials/demo", params={"class_id": class_id}).json()
    before = {f.file_id: f.status for f in library.list_files(class_id)}
    for r in group_rows(client, class_id, out):
        decide(client, r, "approve")
    detail = client.get(f"/agents/materials/runs/{out['thread_id']}", params={"class_id": class_id}).json()
    syllabus = next(r for r in detail["revisions"] if r["base_file_name"].startswith("Bio10_Syllabus"))
    assert syllabus["status"] == "applied" and syllabus["docx_layout"] == "preserved"

    res = client.get(f"/agents/materials/revisions/{syllabus['draft_file_id']}/docx")
    assert res.status_code == 200
    d = docx.Document(io.BytesIO(res.content))
    cells = [c.text for t in d.tables for row in t.rows for c in row.cells]
    assert NEW_DATE in cells and QUIZ_DATE not in cells, "the date changed inside the original table"

    rv = client.post(f"/agents/materials/revisions/{syllabus['draft_file_id']}/revert")
    assert rv.status_code == 200
    # Back exactly where it was (an unconfirmed auto-label goes back to Needs review, not 'filed').
    assert library.get_file(syllabus["base_file_id"]).status == before[syllabus["base_file_id"]]
    assert library.get_file(syllabus["draft_file_id"]).status == "archived"
    assert client.post(f"/agents/materials/revisions/{syllabus['draft_file_id']}/revert").status_code == 409


def test_stale_draft_is_refused(client):
    class_id = new_class(client, with_assignment=False)
    first = client.post("/agents/materials/demo", params={"class_id": class_id}).json()
    second = client.post("/agents/materials/demo", params={"class_id": class_id}).json()
    for r in group_rows(client, class_id, first):
        decide(client, r, "approve")
    for r in group_rows(client, class_id, second):
        decide(client, r, "approve")
    detail = client.get(f"/agents/materials/runs/{second['thread_id']}", params={"class_id": class_id}).json()
    assert all(r["status"] == "not_applied" for r in detail["revisions"]), \
        "drafts of replaced versions never apply, and say so instead of looking queued"
    assert all(library.get_file(r["draft_file_id"]).status == "draft" for r in detail["revisions"])
    applies = [s for s in detail["steps"] if s.get("tool") == "apply_revision"]
    assert applies and all("stale draft" in s["result"] for s in applies)


def test_tools_only_see_the_runs_class(client):
    other = new_class(client, with_assignment=False)
    target = library.list_files(other)[0].file_id
    mine = new_class(client, with_assignment=False)
    planner = DemoPlanner(steps=[
        AIMessage("", tool_calls=[{"name": "read_file", "args": {"file_id": target}, "id": "a"},
                                  {"name": "draft_revision", "args": {"file_id": target, "instructions": "x",
                                                                       "date_changes": [{"old": QUIZ_DATE, "new": NEW_DATE}]},
                                   "id": "b"}]),
        AIMessage("done"),
    ])
    out = runner.run({"messages": [("user", "try another class")]}, class_id=mine,
                     graph=build_agent("offline", planner=planner))
    assert out["status"] == "done"
    with connect() as conn:
        n = conn.execute("SELECT COUNT(*) FROM material_revisions WHERE base_file_id = ?", (target,)).fetchone()[0]
    assert n == 0


def test_real_run_needs_keys(client):
    res = client.post("/agents/materials/run", json={"class_id": 1, "instruction": "Push Unit 3 back a week"})
    assert res.status_code == 503 and "materials" in res.json()["detail"]


@pytest.mark.parametrize("mode", ["workers", "solo"])
def test_both_modes_have_the_same_guarded_tools(mode, monkeypatch):
    from app.agents.materials import tools as t

    class FakeEditor:
        label = "fake"

        def edit(self, **_):
            raise AssertionError("not called")

    names = [x.name for x in t.make_tools(mode, FakeEditor())]
    assert names == ["list_files", "search_library", "read_file", "list_assignments", "shift_dates",
                     "draft_revision", "apply_revision", "update_assignment"]
    tools = t.make_tools(mode, FakeEditor())
    for tool in tools:  # the class always comes from the run, never from the model
        assert not {"runtime", "class_id"} & set(tool.tool_call_schema.model_json_schema().get("properties", {}))
    props = next(x for x in tools if x.name == "draft_revision").tool_call_schema.model_json_schema()["properties"]
    assert ("edits" in props) == (mode == "solo") and ("instructions" in props) == (mode == "workers")


# ---------------------------------------------------------------- access (app/shared/auth.py)
@pytest.fixture
def as_user(client):
    from app.main import app
    from app.shared.auth import Actor, authenticate

    previous = app.dependency_overrides[authenticate]

    def use(role: str, user_id: int) -> None:
        app.dependency_overrides[authenticate] = lambda: Actor(role, user_id)

    yield use
    app.dependency_overrides[authenticate] = previous


def test_only_the_classs_teacher_can_see_or_change_its_materials(client, as_user):
    class_id = new_class(client, with_assignment=False)  # owned by teacher 3
    out = client.post("/agents/materials/demo", params={"class_id": class_id}).json()
    draft = group_rows(client, class_id, out)[0]["action_args"]["draft_file_id"]

    as_user("teacher", 3)
    assert client.get(f"/agents/materials/runs/{out['thread_id']}", params={"class_id": class_id}).status_code == 200
    assert client.get(f"/agents/materials/revisions/{draft}/docx").status_code == 200
    # The owner asking under one of their other classes doesn't get this run either.
    assert client.get(f"/agents/materials/runs/{out['thread_id']}", params={"class_id": 3}).status_code == 404

    as_user("teacher", 1)
    assert client.get(f"/agents/materials/runs/{out['thread_id']}", params={"class_id": class_id}).status_code == 403
    assert client.get(f"/agents/materials/runs/{out['thread_id']}").status_code in (403, 422)
    assert client.get("/agents/materials/runs", params={"class_id": class_id}).status_code == 403
    assert client.get(f"/agents/materials/revisions/{draft}/docx").status_code == 403
    assert client.post(f"/agents/materials/revisions/{draft}/revert").status_code == 403
    assert client.post("/agents/materials/demo", params={"class_id": class_id}).status_code == 403


def test_runs_other_agents_start_show_up_in_the_panel(client):
    """The misconception finder calls runner.run directly; the teacher reviews it here."""
    class_id = new_class(client, with_assignment=False)
    out = runner.run({"messages": [("user", f"Class id: {class_id}. Instruction: Reteach light reactions")]},
                     class_id=class_id, graph=build_agent(script=[AIMessage("Nothing to change.")]))
    assert out["status"] == "done"
    runs = client.get("/agents/materials/runs", params={"class_id": class_id}).json()["runs"]
    mine = next(r for r in runs if r["thread_id"] == out["thread_id"])
    assert mine["instruction"] == "Reteach light reactions" and mine["status"] == "done"
    assert mine["output"] == "Nothing to change."


# ---------------------------------------------------------------- review fixes
def test_docx_in_place_applies_replace_all_to_every_occurrence(tmp_path):
    import docx

    from app.agents.materials.documents import write_docx

    base = tmp_path / "base.docx"
    d = docx.Document()
    for line in ("Unit 3 schedule", "Quiz: Nov 12", "Lab day", "Quiz: Nov 12"):
        d.add_paragraph(line)
    d.save(str(base))
    text = "\n".join(p.text for p in d.paragraphs)
    new, applied, _ = apply_edits(text, [{"find": "Quiz: Nov 12", "replace": "Quiz: Nov 19", "replace_all": True,
                                          "reason": ""}])
    assert new.count("Nov 19") == 2
    assert write_docx(tmp_path / "out.docx", new, base=base, edits=applied) == "preserved"
    out = [p.text for p in docx.Document(str(tmp_path / "out.docx")).paragraphs]
    assert out.count("Quiz: Nov 19") == 2 and "Quiz: Nov 12" not in out


def test_split_exact_always_cuts_after_whitespace():
    text = "x" * 2500 + " tail\n" + "y" * 50
    chunks = split_exact(text, size=1000)
    assert "".join(chunks) == text and all(c[-1].isspace() for c in chunks[:-1])


def test_agent_version_rechunked_by_the_library_still_reads_exactly(client):
    """The Library's reprocess rewrites a version's chunks with the overlapping filing chunker."""
    from app.agents.filing.pipeline import split_text

    text = "\n".join(f"Line {i}: the quick brown fox jumps over the lazy dog near the river bank." for i in range(80))
    with connect() as conn:
        fid = conn.execute("INSERT INTO library_files (class_id, original_name, stored_path, status, created_by) "
                           "VALUES (1, 'v2.docx', 'x/v2.docx', 'filed', 'agent:materials')").lastrowid
        conn.executemany("INSERT INTO library_chunks (file_id, chunk_idx, text) VALUES (?, ?, ?)",
                         [(fid, i, c) for i, c in enumerate(split_text(text))])
    assert full_text(fid) == text


def test_a_run_cut_off_by_a_restart_shows_as_interrupted(client):
    class_id = new_class(client, with_assignment=False)
    with connect() as conn:  # what a reload mid-run leaves behind: 'running', but nothing running it
        conn.execute("INSERT INTO materials_runs (thread_id, class_id, instruction, status) "
                     "VALUES ('materials-cutoff', ?, 'Move Unit 3', 'running')", (class_id,))
    runs = client.get("/agents/materials/runs", params={"class_id": class_id}).json()["runs"]
    row = next(r for r in runs if r["thread_id"] == "materials-cutoff")
    assert row["status"] == "error" and "Interrupted" in row["error"]
    detail = client.get("/agents/materials/runs/materials-cutoff", params={"class_id": class_id}).json()
    assert detail["status"] == "error"

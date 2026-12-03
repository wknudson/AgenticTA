"""Materials-update API.  Owner: Logan.

    POST /agents/materials/run               {class_id, instruction, mode?, wait?} -> {thread_id} (runs in the background)
                                              This is the standalone, free-text entry point: "push Unit 3 back a
                                              week and add a section on enzymes" works with no insight_id at all
                                              (instruction is the only required field besides class_id). The
                                              misconceptions agent's /insights/{id}/draft route is just a second,
                                              pre-filled caller of the same runner -- it is not a separate code path.
    POST /agents/materials/demo?class_id=     offline run (no keys): moves the Unit 3 quiz a week, pauses for approval
    GET  /agents/materials/runs?class_id=     recent instructions
    GET  /agents/materials/runs/{thread_id}?class_id=   steps, revisions with side-by-side diffs, assignment changes, usage
    GET  /agents/materials/revisions/{file_id}/docx     the new version as .docx (file_id = the draft's library file)
    GET  /agents/materials/revisions/{revision_id}/diff a single revision's structured diff (revision_id = material_revisions.revision_id,
                                              NOT a file id), for a frontend diff view that doesn't want the whole run
    POST /agents/materials/revisions/{file_id}/revert   teacher undo: put the previous version back

Every route names its class (class_id, or a file_id/revision_id the shared auth check resolves),
because app/shared/auth.py only lets a teacher act in classes they own.
Approve / reject goes through the shared Approvals API (/agents/approvals/{id}/decide), so the
Approvals tab and this panel show the same rows. That approval is for PUBLICATION (apply_revision:
makes a draft the current version, archives the one it replaces -- see tools.py, never an
overwrite). It is a second, separate approval from the misconceptions agent's "approve for
drafting" (new -> sent_to_materials), which only asks an agent to write a draft and never touches
library_files.
"""
from __future__ import annotations

import json
import threading
import uuid
from datetime import date, datetime
from typing import Any, Literal

from fastapi import HTTPException, Query
from fastapi.responses import FileResponse
from langchain_core.messages import AIMessage, ToolMessage
from pydantic import BaseModel, Field

from app.shared import approvals, library
from app.shared.agent_router import make_router, require_models
from app.shared.db import connect, now_iso
from app.shared.hitl import checkpointer
from app.shared.llm import model_spec
from app.shared.settings import FILES_DIR

from .agent import (ACTIVE_RUNS, DEMO_INSTRUCTION, build_agent, build_revision_review, demo_planner, demo_targets, reconcile_interrupted,
                    record_run, runner)
from functools import lru_cache

from .documents import full_text, side_by_side
from .tools import DOCX_MIME, tool_json

router = make_router("materials")


class RunIn(BaseModel):
    class_id: int
    instruction: str = Field(min_length=3, max_length=2000)
    mode: Literal["workers", "solo"] = "workers"
    wait: bool = False  # True: block until the run pauses or finishes (evals, scripts)


def _graph_input(instruction: str) -> dict[str, Any]:
    return {"messages": [("user", f"Today is {date.today().isoformat()}.\nInstruction: {instruction}")]}


def _execute(thread_id: str, class_id: int, instruction: str, mode: str) -> dict[str, Any]:
    """MaterialsRunner.run records the outcome (or the error) in materials_runs for the panel."""
    return runner.run(_graph_input(instruction), class_id=class_id, thread_id=thread_id, mode=mode)


@router.post("/run")
def run(body: RunIn):
    require_models("materials", "planner", "editor")
    thread_id = f"materials-{uuid.uuid4().hex[:12]}"
    record_run(thread_id, body.class_id, body.instruction.strip(), body.mode)
    if body.wait:
        return {"thread_id": thread_id, **_execute(thread_id, body.class_id, body.instruction.strip(), body.mode)}

    def background() -> None:
        try:
            _execute(thread_id, body.class_id, body.instruction.strip(), body.mode)
        except Exception:  # noqa: BLE001  already recorded by MaterialsRunner.run
            pass

    ACTIVE_RUNS.add(thread_id)  # before the thread starts, so a poll never sees it as interrupted
    threading.Thread(target=background, name=thread_id, daemon=True).start()
    return {"thread_id": thread_id, "status": "running"}


@router.post("/demo")
def demo(class_id: int = Query(...)):
    """Offline (no API keys): 'Push the Unit 3 quiz back one week' across every document that
    mentions it.  Run the Library demo first so the sample course is filed."""
    file_ids, assignment_ids = demo_targets(class_id)
    if not file_ids:
        raise HTTPException(409, "No document mentions the Unit 3 quiz (2026-11-12). Run the Library demo first.")
    thread_id = f"materials-{uuid.uuid4().hex[:12]}"
    record_run(thread_id, class_id, DEMO_INSTRUCTION, "offline")
    graph = build_agent("offline", planner=demo_planner(file_ids, assignment_ids))
    result = runner.run(_graph_input(DEMO_INSTRUCTION), class_id=class_id, thread_id=thread_id, graph=graph)
    return {"thread_id": thread_id, **result}


# ---------------------------------------------------------------- reading runs
@router.get("/runs")
def runs(class_id: int, limit: int = 20):
    with connect() as conn:
        rows = conn.execute("SELECT * FROM materials_runs WHERE class_id = ? ORDER BY created_at DESC LIMIT ?",
                            (class_id, limit)).fetchall()
    return {"runs": [reconcile_interrupted(r) for r in rows]}


def _clip(v: Any, n: int = 160) -> Any:
    if isinstance(v, str):
        return v if len(v) <= n else v[:n] + "…"
    if isinstance(v, list):
        return [_clip(x, n) for x in v[:12]] + ([f"… {len(v) - 12} more"] if len(v) > 12 else [])
    if isinstance(v, dict):
        return {k: _clip(x, n) for k, x in v.items()}
    return v


def _result_line(name: str, content: str, edited: bool = False) -> str:
    data = tool_json(content)
    if data is None:
        return _clip(str(content), 240)
    if isinstance(data, dict) and "error" in data:
        return f"error: {data['error']}"
    if name in ("list_files", "list_assignments", "search_library") and isinstance(data, list):
        noun = {"list_files": "files", "list_assignments": "assignments", "search_library": "passages"}[name]
        return f"{len(data)} {noun}"
    if name == "shift_dates" and isinstance(data, list):
        return ", ".join(f"{d.get('old')} → {d.get('new')}" for d in data if "new" in d)
    if name == "draft_revision" and isinstance(data, dict):
        extra = f", {len(data.get('warnings') or [])} warning(s)" if data.get("warnings") else ""
        return f"draft v{data.get('version')} of “{data.get('title')}”: {data.get('edits_applied')} edit(s){extra}"
    if name == "read_file" and isinstance(data, dict):
        return f"read “{data.get('title')}” ({data.get('chars')} chars)"
    if name == "apply_revision" and isinstance(data, dict):
        return f"applied version {data.get('version')}"
    if name == "update_assignment" and isinstance(data, dict):
        due = (data.get("after") or {}).get("due_date")
        return f"updated “{data.get('name')}”" + (f", due {due[:10]}" if due else "") + (" (teacher's edit)" if edited else "")
    return _clip(content, 240)


def _steps(messages: list[Any]) -> tuple[list[dict[str, Any]], dict[str, int]]:
    results = {m.tool_call_id: m for m in messages if isinstance(m, ToolMessage)}
    steps, usage = [], {"input_tokens": 0, "output_tokens": 0, "calls": 0}
    for m in messages:
        if not isinstance(m, AIMessage):
            continue
        u = m.usage_metadata or {}
        usage["input_tokens"] += u.get("input_tokens", 0)
        usage["output_tokens"] += u.get("output_tokens", 0)
        usage["calls"] += 1
        text = m.content if isinstance(m.content, str) else " ".join(
            b.get("text", "") for b in m.content if isinstance(b, dict) and b.get("type") == "text")
        if text.strip():
            steps.append({"kind": "message", "text": text.strip()})
        for tc in m.tool_calls:
            res = results.get(tc["id"])
            rejected = res is not None and res.status == "error" and "rejected" in str(res.content)
            status = "pending" if res is None else ("rejected" if rejected else ("error" if res.status == "error" else "done"))
            payload = tool_json(res.content) if res is not None else None
            if status == "done" and isinstance(payload, dict) and "error" in payload:
                status = "error"
            edited = res is not None and "human reviewer replaced" in str(res.content)
            steps.append({"kind": "tool", "id": tc["id"], "tool": tc["name"],
                          "args": _clip(tc["args"]),
                          "status": status,
                          "result": None if res is None else (
                              str(res.content) if rejected else _result_line(tc["name"], res.content, edited))})
    return steps, usage


def _seconds(rows: list[Any]) -> float:
    total = 0.0
    for r in rows:
        if r["finished_at"]:
            a = datetime.fromisoformat(r["started_at"].replace("Z", "+00:00"))
            b = datetime.fromisoformat(r["finished_at"].replace("Z", "+00:00"))
            total += (b - a).total_seconds()
    return round(total, 2)


@lru_cache(maxsize=256)
def _diff(base_file_id: int, draft_file_id: int) -> dict[str, Any]:
    """Drafts never change once saved, so their diff is computed once (the panel polls)."""
    return side_by_side(full_text(base_file_id), full_text(draft_file_id))


def _shown_status(rev: Any, approval: dict[str, Any] | None, run: dict[str, Any]) -> str:
    """'not_applied': the teacher approved it but applying failed (e.g. the document changed since
    the draft), so it must not look like it's still about to apply."""
    if (rev["status"] == "draft" and approval and approval["status"] in ("approved", "edited")
            and run["status"] in ("done", "error")):
        return "not_applied"
    return rev["status"]


def run_detail(thread_id: str, class_id: int | None = None) -> dict[str, Any]:
    with connect() as conn:
        run_row = conn.execute("SELECT * FROM materials_runs WHERE thread_id = ?", (thread_id,)).fetchone()
        if run_row is None:
            raise HTTPException(404, "run not found")
        if class_id is not None and run_row["class_id"] != class_id:
            raise HTTPException(404, "run not found in this class")
        revs = conn.execute("SELECT * FROM material_revisions WHERE thread_id = ? AND status != 'superseded' "
                            "ORDER BY revision_id",
                            (thread_id,)).fetchall()
        changes = conn.execute("SELECT * FROM material_assignment_changes WHERE thread_id = ? ORDER BY change_id",
                               (thread_id,)).fetchall()
        agent_rows = conn.execute("SELECT started_at, finished_at FROM agent_runs WHERE thread_id = ?",
                                  (thread_id,)).fetchall()
    run_info = reconcile_interrupted(run_row)
    cp = checkpointer().get_tuple({"configurable": {"thread_id": thread_id}})
    values = cp.checkpoint.get("channel_values", {}) if cp else {}
    steps, planner_usage = _steps(values.get("messages") or [])
    rows = [a for a in approvals.list_approvals(class_id=run_row["class_id"], status=None, agent="materials")
            if a["thread_id"] == thread_id]
    by_draft = {a["action_args"].get("draft_file_id"): a for a in rows if a["action_name"] == "apply_revision"}

    revisions = []
    for r in revs:
        draft, base = library.get_file(r["draft_file_id"]), library.get_file(r["base_file_id"])
        if draft is None or base is None:
            continue
        appr = by_draft.get(r["draft_file_id"])
        revisions.append({
            "revision_id": r["revision_id"], "draft_file_id": r["draft_file_id"], "base_file_id": r["base_file_id"],
            "title": draft.title or draft.original_name, "file_name": draft.original_name,
            "base_file_name": base.original_name, "unit": draft.unit, "doc_type": draft.doc_type,
            "version": draft.version, "base_version": base.version, "status": _shown_status(r, appr, run_info),
            "summary": r["summary"], "instructions": r["instructions"],
            "date_changes": json.loads(r["date_changes"]), "edits": json.loads(r["edits_json"]),
            "failed": json.loads(r["failed_json"]), "warnings": json.loads(r["warnings_json"]),
            "editor": r["editor"], "docx_layout": r["docx_layout"],
            "usage": {"input_tokens": r["input_tokens"], "output_tokens": r["output_tokens"], "latency_ms": r["latency_ms"]},
            "approval": None if appr is None else {"approval_id": appr["approval_id"], "status": appr["status"],
                                                   "allowed_decisions": appr["allowed_decisions"]},
            "diff": _diff(r["base_file_id"], r["draft_file_id"]),
        })

    applied = {c["assignment_id"]: c for c in changes}
    assignment_changes = []
    with connect() as conn:
        for a in rows:
            if a["action_name"] != "update_assignment":
                continue
            aid = a["action_args"].get("assignment_id")
            cur = conn.execute("SELECT assignment_id, assignment_name, due_date, description, max_points FROM assignments "
                               "WHERE assignment_id = ?", (aid,)).fetchone()
            done = applied.get(aid)
            assignment_changes.append({
                "approval_id": a["approval_id"], "status": a["status"], "allowed_decisions": a["allowed_decisions"],
                "description": a["description"], "proposed": a["action_args"],
                "decision": a["decision"], "assignment": dict(cur) if cur else None,
                "before": json.loads(done["before_json"]) if done else None,
                "after": json.loads(done["after_json"]) if done else None,
            })

    editor_usage = {"input_tokens": sum(r["input_tokens"] or 0 for r in revs),
                    "output_tokens": sum(r["output_tokens"] or 0 for r in revs),
                    "calls": len([r for r in revs if r["editor"] not in ("planner", "offline")]),
                    "latency_ms": sum(r["latency_ms"] or 0 for r in revs)}
    mode = run_row["mode"]
    models = {}
    if mode != "offline":
        p = model_spec("materials", "planner")
        models["planner"] = f"{p['provider']}:{p['model']}"
        if mode == "workers":
            e = model_spec("materials", "editor")
            models["editor"] = f"{e['provider']}:{e['model']}"
    return {
        **run_info,
        "steps": steps,
        "revisions": revisions,
        "assignment_changes": assignment_changes,
        "pending_approvals": sum(1 for a in rows if a["status"] == "pending"),
        "usage": {"planner": planner_usage, "editor": editor_usage, "agent_seconds": _seconds(agent_rows),
                  "models": models},
    }


@router.get("/runs/{thread_id}")
def get_run(thread_id: str, class_id: int = Query(...)):
    """class_id is required so the shared auth check knows whose class this is."""
    return run_detail(thread_id, class_id)


# ---------------------------------------------------------------- versions
def _revision(draft_file_id: int) -> Any:
    with connect() as conn:
        r = conn.execute("SELECT * FROM material_revisions WHERE draft_file_id = ?", (draft_file_id,)).fetchone()
    if r is None:
        raise HTTPException(404, "revision not found")
    return r


@router.get("/revisions/{file_id}/docx")
def download_docx(file_id: int):
    """{file_id} is the draft version's library file (the shared auth check resolves its class)."""
    draft_file_id = file_id
    _revision(draft_file_id)
    f, rel = library.get_file(draft_file_id), library.stored_path(draft_file_id)
    if f is None or rel is None or not (FILES_DIR / rel).is_file():
        raise HTTPException(404, "file not found")
    return FileResponse(FILES_DIR / rel, filename=f.original_name, media_type=DOCX_MIME)


@router.post("/revisions/{file_id}/submit")
def submit_revision(file_id: int):
    """Queue an unsubmitted draft; the existing approval API still controls publication."""
    rev = _revision(file_id)
    with connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        current = conn.execute("SELECT status FROM material_revisions WHERE draft_file_id = ?", (file_id,)).fetchone()
        base = conn.execute("SELECT status FROM library_files WHERE file_id = ?", (rev["base_file_id"],)).fetchone()
        draft = conn.execute("SELECT status FROM library_files WHERE file_id = ?", (file_id,)).fetchone()
        if current["status"] != "draft" or draft is None or draft["status"] != "draft":
            raise HTTPException(409, "Only an unsubmitted draft can be sent for review.")
        if base is None or base["status"] not in ("filed", "needs_review"):
            raise HTTPException(409, "This draft is stale. Request a revision of the current file instead.")
        if conn.execute("SELECT 1 FROM approvals WHERE agent = 'materials' AND action_name = 'apply_revision' "
                        "AND json_extract(action_args, '$.draft_file_id') = ?", (file_id,)).fetchone():
            raise HTTPException(409, "This draft already has a review decision or pending approval.")
        updated = conn.execute("UPDATE materials_runs SET status = 'running', error = NULL WHERE thread_id = ? "
                               "AND status IN ('done', 'error')", (rev["thread_id"],))
        if updated.rowcount != 1:
            raise HTTPException(409, "Wait until the existing run and its approvals finish.")
    return runner.run({"review_draft_file_id": file_id}, class_id=rev["class_id"],
                      thread_id=rev["thread_id"], graph=build_revision_review())


@router.get("/revisions/{revision_id}/diff")
def revision_diff(revision_id: int):
    """{revision_id} is material_revisions.revision_id (NOT a library file id -- base_file_id and
    draft_file_id are already in the response for callers that need those). The storage already
    exists as two file versions (base_file_id, draft_file_id, both rows in library_files); this
    endpoint is purely computed -- the same cached line-level diff (_diff, difflib-based, via
    documents.side_by_side) the run-detail panel embeds per revision, exposed standalone so a
    frontend diff view can fetch just one revision's diff without pulling the whole run."""
    with connect() as conn:
        r = conn.execute("SELECT * FROM material_revisions WHERE revision_id = ?", (revision_id,)).fetchone()
    if r is None:
        raise HTTPException(404, "revision not found")
    return {
        "revision_id": r["revision_id"],
        "class_id": r["class_id"],
        "base_file_id": r["base_file_id"],
        "draft_file_id": r["draft_file_id"],
        "status": r["status"],
        **_diff(r["base_file_id"], r["draft_file_id"]),
    }


@router.post("/revisions/{file_id}/revert")
def revert(file_id: int):
    """Teacher action (not the agent): archive an applied revision and make the version it
    replaced current again.  Nothing is deleted.  {file_id} is the applied revision's file."""
    draft_file_id = file_id
    r = _revision(draft_file_id)
    with connect() as conn:
        d = conn.execute("SELECT status FROM library_files WHERE file_id = ?", (draft_file_id,)).fetchone()
        if r["status"] != "applied" or d is None or d["status"] != "filed":
            raise HTTPException(409, "only the current, applied version can be reverted")
        conn.execute("UPDATE library_files SET status = 'archived' WHERE file_id = ?", (draft_file_id,))
        # Back to where it was: unconfirmed labels (a review reason) go back to the Needs-review queue.
        conn.execute("UPDATE library_files SET status = CASE WHEN review_reason IS NOT NULL THEN 'needs_review' "
                     "ELSE 'filed' END WHERE file_id = ?", (r["base_file_id"],))
        conn.execute("UPDATE material_revisions SET status = 'reverted', decided_at = ? WHERE draft_file_id = ?",
                     (now_iso(), draft_file_id))
    return {"reverted": draft_file_id, "current": r["base_file_id"]}

"""Materials-update agent: planner + workers (hierarchical task decomposition).  Owner: Logan.

    teacher instruction
          |
    PLANNER (claude-sonnet-5-5, create_agent)       decides WHAT changes: finds every affected
      list_files / search_library -> read_file        document and assignment, does date math
      -> shift_dates                                  with a deterministic tool
          |
          +-- draft_revision(file A) --> EDITOR (local qwen2.5:7b)  \\  one worker per document, run
          +-- draft_revision(file B) --> EDITOR (local qwen2.5:7b)   }  in parallel; each returns
          +-- draft_revision(file C) --> EDITOR (local qwen2.5:7b)  /   find/replace edits that code applies + checks
          |
    apply_revision x N + update_assignment x M   --> ONE approval group in the Approvals inbox
          |                                          (approve / reject each; nothing applies before)
    final summary for the teacher

Modes (same tools, same guardrails; used for the cost/latency comparison in LangSmith):
    workers  planner + cheap editor model (the design)
    solo     the planner reads full documents and writes the edits itself (the baseline)
    offline  scripted planner + rule-based editor, no API keys (demo and tests)

Middleware, outermost first:
    BlockedActionsMiddleware   shared hard blocks (grades, deletes, outbound messages)
    SummarizationMiddleware    "solo" mode only: it reads whole documents with no preview cap,
                               so it's the only mode that can plausibly hit a large context.
                               "workers" mode (the design) never needs it: read_file previews
                               are capped (tools.py PREVIEW_CHARS), so it's left out there.
    ModelCallLimitMiddleware   planner can't loop forever
    ToolCallLimitMiddleware    at most 15 editor jobs per run (cost cap; one planner turn can start many)
    HumanInTheLoopMiddleware   apply_revision (approve/reject), update_assignment (approve/edit/reject)
"""
from __future__ import annotations

import json
import uuid
from typing import Annotated, Any, Sequence, TypedDict

from langchain.agents import create_agent
from langchain.agents.middleware import (
    HumanInTheLoopMiddleware,
    ModelCallLimitMiddleware,
    SummarizationMiddleware,
    ToolCallLimitMiddleware,
)
from langchain_core.callbacks import CallbackManagerForLLMRun
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage, BaseMessage, ToolMessage
from langchain_core.outputs import ChatGeneration, ChatResult
from langgraph.graph import END, START, StateGraph
from langgraph.graph.message import add_messages
from langgraph.prebuilt import ToolNode
from langgraph.types import interrupt

from app.shared import approvals
from app.shared.db import connect, now_iso
from app.shared.guardrails import BlockedActionsMiddleware, assert_safe_toolset
from app.shared.hitl import HitlRunner, checkpointer, hitl_request
from app.shared.llm import get_model

from .editor import LLMEditor, OfflineEditor
from .prompts import PLANNER_PROMPT_SOLO, PLANNER_PROMPT_WORKERS
from .tools import Mode, apply_revision, make_tools, tool_json

MAX_EDITOR_JOBS = 15


class RevisionReviewState(TypedDict, total=False):
    messages: Annotated[list[Any], add_messages]
    review_draft_file_id: int
    review_approved: bool


def build_revision_review():
    """Submit an existing draft through HITL without asking a model to plan again."""
    def request_review(state: RevisionReviewState):
        file_id = state["review_draft_file_id"]
        action = {"name": "apply_revision", "args": {"draft_file_id": file_id},
                  "allowed_decisions": ["approve", "reject"]}
        action["description"] = _describe_revision(action)
        decision = interrupt(hitl_request([action]))["decisions"][0]
        approved = decision["type"] == "approve"
        return {"review_approved": approved, "messages": [
            AIMessage("Revision approved for application." if approved else "Revision rejected; original unchanged.",
                      tool_calls=[{"name": "apply_revision", "args": action["args"],
                                   "id": f"revision-review-{uuid.uuid4().hex}"}] if approved else [])]}

    graph = StateGraph(RevisionReviewState)
    graph.add_node("request_review", request_review)
    graph.add_node("apply_reviewed_revision", ToolNode([apply_revision]))
    graph.add_edge(START, "request_review")
    graph.add_conditional_edges("request_review", lambda s: "apply_reviewed_revision" if s["review_approved"] else END)
    graph.add_edge("apply_reviewed_revision", END)
    return graph.compile(checkpointer=checkpointer())

# ---------------------------------------------------------------- approval descriptions (shown in the inbox)
def _describe_revision(tool_call: dict[str, Any], *_: Any) -> str:
    draft_id = tool_call["args"].get("draft_file_id")
    with connect() as conn:
        r = conn.execute(
            """SELECT f.title, f.original_name, f.version, r.summary, r.warnings_json
               FROM library_files f LEFT JOIN material_revisions r ON r.draft_file_id = f.file_id
               WHERE f.file_id = ?""", (draft_id,)).fetchone()
    if r is None:
        return f"Apply draft {draft_id}?"
    warn = json.loads(r["warnings_json"] or "[]")
    text = f"Apply version {r['version']} of “{r['title'] or r['original_name']}”: {r['summary'] or 'revised'}"
    return text + (f" ({len(warn)} warning{'s' if len(warn) != 1 else ''})" if warn else "")


def _describe_assignment(tool_call: dict[str, Any], *_: Any) -> str:
    args = tool_call["args"]
    with connect() as conn:
        a = conn.execute("SELECT assignment_name, due_date FROM assignments WHERE assignment_id = ?",
                         (args.get("assignment_id"),)).fetchone()
    if a is None:
        return f"Change assignment {args.get('assignment_id')}?"
    parts = []
    if args.get("due_date"):
        parts.append(f"due {(a['due_date'] or 'none')[:10]} → {str(args['due_date'])[:10]}")
    if args.get("description") is not None:
        parts.append("new description")
    return f"Change “{a['assignment_name']}”: {', '.join(parts) or 'update'}"


# ---------------------------------------------------------------- the agent
def build_agent(mode: Mode | None = None, planner: BaseChatModel | None = None,
                script: Sequence[AIMessage] | None = None):
    """planner: a scripted model for offline runs; None = the real planner from config.yaml.
    script: a list of AIMessages for a scripted planner (the shared HitlRunner and tests use
    this form); scripted runs use the offline editor so they never need an API key."""
    if script is not None and planner is None:
        planner = get_model("materials", "planner", script=script)
    mode = mode or ("offline" if planner is not None else "workers")
    editor = OfflineEditor() if mode == "offline" else (LLMEditor() if mode == "workers" else None)
    tools = make_tools(mode, editor)
    assert_safe_toolset(tools)
    middleware: list[Any] = [
        BlockedActionsMiddleware(),
        ModelCallLimitMiddleware(run_limit=30),
        ToolCallLimitMiddleware(tool_name="draft_revision", run_limit=MAX_EDITOR_JOBS),
        HumanInTheLoopMiddleware(interrupt_on={
            "apply_revision": {"allowed_decisions": ["approve", "reject"], "description": _describe_revision},
            "update_assignment": {"allowed_decisions": ["approve", "edit", "reject"], "description": _describe_assignment},
        }),
    ]
    if planner is None:
        planner = get_model("materials", "planner", timeout=180, max_retries=2)
        # Only "solo" mode can plausibly hit a large context: it reads whole documents with no
        # preview limit (tools.py PREVIEW_CHARS applies only outside solo).  In "workers" mode
        # (the actual design) read_file previews are capped at ~5000 chars and search/list
        # results are capped too, so 60k tokens of conversation never realistically accumulates
        # -- no test exercises it, and it was pure defensive weight on the production path.
        if mode == "solo":
            middleware.insert(1, SummarizationMiddleware(model=get_model("materials", "editor"),
                                                         trigger=("tokens", 60_000), keep=("messages", 12)))
    graph = create_agent(
        model=planner,
        tools=tools,
        system_prompt=PLANNER_PROMPT_SOLO if mode == "solo" else PLANNER_PROMPT_WORKERS,
        middleware=middleware,
        checkpointer=checkpointer(),
        name="materials",
    )
    return graph.with_config(tags=[f"mode:{mode}"], metadata={"mode": mode})


# ---------------------------------------------------------------- run bookkeeping
def record_run(thread_id: str, class_id: int, instruction: str, mode: Mode) -> None:
    """Idempotent: the router records a run before starting it (so the panel shows 'running'),
    and MaterialsRunner.run records runs other agents start."""
    with connect() as conn:
        conn.execute("INSERT OR IGNORE INTO materials_runs (thread_id, class_id, instruction, mode, updated_at) "
                     "VALUES (?, ?, ?, ?, ?)", (thread_id, class_id, instruction, mode, now_iso()))


def finish_run(thread_id: str, result: dict[str, Any] | None = None, error: str | None = None) -> None:
    status = "error" if error else (result or {}).get("status", "done")
    with connect() as conn:
        conn.execute("UPDATE materials_runs SET status = ?, output = COALESCE(?, output), error = ?, updated_at = ? "
                     "WHERE thread_id = ?",
                     (status, (result or {}).get("output"), error, now_iso(), thread_id))


# Runs executing in THIS process.  A materials_runs row still marked 'running' that isn't in here
# was cut off (e.g. the dev server reloaded mid-run) and is reported as interrupted.
ACTIVE_RUNS: set[str] = set()
INTERRUPTED = "Interrupted: the agents service restarted while this instruction was running. Run it again."


def reconcile_interrupted(row: Any) -> dict[str, Any]:
    """A run row as the panel should see it; marks a cut-off run as an error (once, in the DB too)."""
    d = dict(row)
    if d["status"] == "running" and d["thread_id"] not in ACTIVE_RUNS:
        finish_run(d["thread_id"], error=INTERRUPTED)
        d.update(status="error", error=INTERRUPTED)
    return d


def run_mode(thread_id: str) -> Mode:
    with connect() as conn:
        r = conn.execute("SELECT mode FROM materials_runs WHERE thread_id = ?", (thread_id,)).fetchone()
    return r["mode"] if r else "workers"


def _instruction_of(graph_input: Any) -> str:
    """The teacher's instruction from a run's first message (for the panel's run list)."""
    msgs = graph_input.get("messages", []) if isinstance(graph_input, dict) else []
    text = next((m[1] if isinstance(m, tuple) else getattr(m, "content", "") for m in msgs), "")
    text = text if isinstance(text, str) else str(text)
    return (text.split("Instruction:", 1)[1] if "Instruction:" in text else text).strip()[:4000] or "(no instruction)"


class MaterialsRunner(HitlRunner):
    """HitlRunner that (1) records every run in materials_runs, including ones other agents start
    (the misconception finder hands approved recommendations to runner.run), so they show in the
    panel; (2) rebuilds a paused run in the SAME mode it started in; (3) marks revisions the
    teacher rejected once the decision stands."""

    def run(self, graph_input: Any, *, class_id: int | None, thread_id: str | None = None,
            graph: Any = None, **build_kwargs: Any) -> dict[str, Any]:
        thread_id = thread_id or f"materials-{uuid.uuid4().hex[:12]}"
        ACTIVE_RUNS.add(thread_id)
        try:
            if class_id is not None:
                record_run(thread_id, class_id, _instruction_of(graph_input),
                           build_kwargs.get("mode") or ("offline" if graph is not None else "workers"))
            try:
                result = super().run(graph_input, class_id=class_id, thread_id=thread_id, graph=graph,
                                     **build_kwargs)
            except Exception as e:
                finish_run(thread_id, error=f"{type(e).__name__}: {e}")
                raise
            finish_run(thread_id, result)
            return result
        finally:
            ACTIVE_RUNS.discard(thread_id)

    def resume(self, group_id: str, decisions: list[dict[str, Any]]) -> dict[str, Any]:
        with connect() as conn:
            rows = conn.execute("SELECT thread_id, action_name, action_args, status FROM approvals "
                                "WHERE group_id = ? ORDER BY position", (group_id,)).fetchall()
        thread_id = rows[0]["thread_id"]
        if thread_id not in self._live_graphs:  # e.g. the service restarted while waiting for the teacher
            mode = run_mode(thread_id)
            try:
                cp = checkpointer().get_tuple({"configurable": {"thread_id": thread_id}})
                review_only = cp and cp.checkpoint.get("channel_values", {}).get("review_draft_file_id")
                self._live_graphs[thread_id] = build_revision_review() if review_only else (
                    build_agent("offline", planner=DemoPlanner(steps=[_demo_summary])) if mode == "offline"
                    else build_agent(mode))
            except Exception as e:  # e.g. no API key: nothing ran, so the decision goes back to pending
                raise approvals.ResumeFailed(str(e), still_waiting=True) from e
        try:
            result = super().resume(group_id, decisions)
        except approvals.ResumeFailed as e:
            if not e.still_waiting:  # the decided actions ran; only a later step failed
                self._mark_rejected(rows)
                finish_run(thread_id, error=str(e))
            raise
        self._mark_rejected(rows)
        finish_run(thread_id, result)
        return result

    @staticmethod
    def _mark_rejected(rows: list[Any]) -> None:
        with connect() as conn:
            for r in rows:
                if r["action_name"] == "apply_revision" and r["status"] == "rejected":
                    conn.execute("UPDATE material_revisions SET status = 'rejected', decided_at = ? "
                                 "WHERE draft_file_id = ? AND status = 'draft'",
                                 (now_iso(), json.loads(r["action_args"]).get("draft_file_id")))


runner = MaterialsRunner("materials", build_agent)


# ---------------------------------------------------------------- offline demo
class DemoPlanner(BaseChatModel):
    """Scripted planner for the offline demo.  A step is an AIMessage, or a function of the
    conversation so far (to use ids that only exist at run time, like new draft ids)."""

    steps: list[Any]
    position: int = 0

    @property
    def _llm_type(self) -> str:
        return "materials-demo-planner"

    def bind_tools(self, tools: Any, **kwargs: Any) -> "DemoPlanner":  # type: ignore[override]
        return self

    def _generate(self, messages: list[BaseMessage], stop: list[str] | None = None,
                  run_manager: CallbackManagerForLLMRun | None = None, **kwargs: Any) -> ChatResult:
        step = self.steps[min(self.position, len(self.steps) - 1)]
        self.position += 1
        msg = step(messages) if callable(step) else step
        return ChatResult(generations=[ChatGeneration(message=msg)])


def _tool_results(messages: list[BaseMessage], name: str) -> list[dict[str, Any]]:
    out = []
    for m in messages:
        if isinstance(m, ToolMessage) and m.name == name and m.status != "error":
            data = tool_json(m.content)
            if isinstance(data, dict):
                out.append(data)
    return out


def _demo_summary(messages: list[BaseMessage]) -> AIMessage:
    applied = _tool_results(messages, "apply_revision")
    updated = _tool_results(messages, "update_assignment")
    rejected = sum(1 for m in messages if isinstance(m, ToolMessage) and m.status == "error"
                   and m.name in ("apply_revision", "update_assignment"))
    ok_docs = sum(1 for a in applied if "applied" in a)
    ok_asg = sum(1 for u in updated if "updated" in u)
    return AIMessage(f"Offline demo finished: {ok_docs} document(s) updated, {ok_asg} assignment(s) changed, "
                     f"{rejected} change(s) rejected by the teacher. Unit 3 quiz moved from 2026-11-12 to 2026-11-19.")


def demo_planner(file_ids: list[int], assignment_ids: list[int]) -> DemoPlanner:
    """What a real planner does for 'Push the Unit 3 quiz back one week', with no API key."""
    from app.shared import library  # noqa: PLC0415

    change = [{"old": "2026-11-12", "new": "2026-11-19"}]
    names = []
    for fid in file_ids:
        f = library.get_file(fid)
        names.append(f.original_name if f else f"file {fid}")

    def request_approvals(messages: list[BaseMessage]) -> AIMessage:
        drafts = [r["draft_file_id"] for r in _tool_results(messages, "draft_revision") if "draft_file_id" in r]
        calls = [{"name": "apply_revision", "args": {"draft_file_id": d}, "id": f"apply{d}"} for d in drafts]
        calls += [{"name": "update_assignment", "args": {"assignment_id": a, "due_date": "2026-11-19"}, "id": f"asg{a}"}
                  for a in assignment_ids]
        return AIMessage("Drafts look right; asking the teacher to approve them together.", tool_calls=calls)

    return DemoPlanner(steps=[
        AIMessage("", tool_calls=[{"name": "search_library", "args": {"query": "Unit 3 quiz"}, "id": "s1"},
                                  {"name": "list_assignments", "args": {}, "id": "s2"}]),
        AIMessage("", tool_calls=[{"name": "shift_dates", "args": {"dates": ["2026-11-12"], "days": 7}, "id": "d1"}]),
        AIMessage("", tool_calls=[
            {"name": "draft_revision", "id": f"r{fid}", "args": {
                "file_id": fid, "date_changes": change,
                "instructions": "Move the Unit 3 quiz from 2026-11-12 to 2026-11-19. Change nothing else."}}
            for fid in file_ids]),
        request_approvals,
        _demo_summary,
    ])


def demo_targets(class_id: int) -> tuple[list[int], list[int]]:
    """Current documents that mention the Unit 3 quiz date, and assignments named like the Unit 3 quiz."""
    from .documents import date_mentions, full_text  # noqa: PLC0415

    with connect() as conn:
        files = conn.execute("SELECT file_id FROM library_files WHERE class_id = ? AND status IN ('filed', 'needs_review') "
                             "ORDER BY file_id", (class_id,)).fetchall()
        asg = conn.execute("SELECT assignment_id FROM assignments WHERE class_id = ? AND assignment_name LIKE '%unit 3%quiz%'",
                           (class_id,)).fetchall()
    file_ids = [r["file_id"] for r in files if date_mentions(full_text(r["file_id"]), "2026-11-12")]
    return file_ids, [r["assignment_id"] for r in asg]


DEMO_INSTRUCTION = "Push the Unit 3 quiz back one week."

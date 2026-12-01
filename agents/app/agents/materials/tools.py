"""Materials-update tools.  Owner: Logan.

Every tool is scoped to the run's class: the class id comes from the run config
(HitlRunner puts it in metadata), never from the model, so a confused or injected prompt
can't touch another class's files.

    read-only     list_files, search_library, read_file, list_assignments, shift_dates
    drafts        draft_revision      (a new DRAFT version; students and search never see drafts)
    consequential apply_revision, update_assignment   (pause for the teacher: see agent.py)

Revisions are NEW VERSIONS (library_files.version_of -> the first version); originals are
archived, never modified, so every change can be undone.  Points and grades are out of scope.
"""
from __future__ import annotations

import json
import re
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any, Callable, Literal, TypedDict

from langchain.tools import ToolRuntime, tool

from app.shared import library
from app.shared.db import connect, now_iso
from app.shared.settings import FILES_DIR

from .documents import (apply_edits, check_revision, full_text, split_exact, unified_preview,
                        write_docx)
from .editor import Editor, EditorResult

Mode = Literal["workers", "solo", "offline"]
PREVIEW_CHARS = 5000        # what the planner sees of a document in workers mode (the editor sees all of it)
DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
_WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


class DateChange(TypedDict):
    old: str  # YYYY-MM-DD
    new: str  # YYYY-MM-DD


class EditIn(TypedDict):
    find: str
    replace: str
    replace_all: bool
    reason: str


def _ctx(runtime: ToolRuntime) -> tuple[int, str | None]:
    cfg = runtime.config or {}
    class_id = (cfg.get("metadata") or {}).get("class_id")
    if class_id is None:
        raise ValueError("materials tools need class_id in the run metadata (use HitlRunner.run)")
    return int(class_id), (cfg.get("configurable") or {}).get("thread_id")


def _err(msg: str, **extra: Any) -> str:
    return json.dumps({"error": msg, **extra})


def tool_json(content: Any) -> Any:
    """The JSON a tool returned.  When the teacher edits a call, LangChain puts a note in front of
    the result ("a human reviewer replaced this tool call ... Tool response:\\n{...}")."""
    text = content if isinstance(content, str) else json.dumps(content)
    if "Tool response:" in text:
        text = text.rsplit("Tool response:", 1)[1]
    starts = [i for i in (text.find("{"), text.find("[")) if i >= 0]
    if not starts:
        return None
    try:
        return json.JSONDecoder().raw_decode(text[min(starts):])[0]
    except ValueError:
        return None


def _class_file(file_id: int, class_id: int):
    f = library.get_file(file_id)
    return f if f is not None and f.class_id == class_id else None


def _family(conn: Any, root: int) -> list[Any]:
    return conn.execute("SELECT * FROM library_files WHERE file_id = ? OR version_of = ? ORDER BY version",
                        (root, root)).fetchall()


def _current_of(conn: Any, root: int) -> Any | None:
    return next((r for r in reversed(_family(conn, root)) if r["status"] in ("filed", "needs_review")), None)


def _parse_day(s: str) -> date:
    return date.fromisoformat(s.strip()[:10])


# ---------------------------------------------------------------- read-only
@tool
def list_files(runtime: ToolRuntime, unit: str | None = None, doc_type: str | None = None) -> str:
    """Every current document in the class with its unit, type, summary and the dates the filing
    system found in it.  Optionally filter by exact unit name or doc_type."""
    class_id, _ = _ctx(runtime)
    files = library.list_files(class_id, unit=unit, doc_type=doc_type)
    return json.dumps([{"file_id": f.file_id, "title": f.title or f.original_name, "file_name": f.original_name,
                        "doc_type": f.doc_type, "unit": f.unit, "version": f.version,
                        "summary": (f.summary or "")[:240], "dates": f.dates} for f in files])


@tool
def search_library(query: str, runtime: ToolRuntime, k: int = 6) -> str:
    """Passages from the class's documents that match the query (keyword + meaning).
    Search several phrasings: the unit, the topic, a date, 'quiz', 'schedule'."""
    class_id, _ = _ctx(runtime)
    hits = library.search(query, class_id, min(max(k, 1), 12))
    return json.dumps([{"file_id": h.file_id, "title": h.file_title, "unit": h.unit, "doc_type": h.doc_type,
                        "page": h.page, "text": h.text[:600]} for h in hits])


def make_read_file(mode: Mode) -> Any:
    limit = None if mode == "solo" else PREVIEW_CHARS

    @tool
    def read_file(file_id: int, runtime: ToolRuntime) -> str:
        """Labels and text of one document (in workers mode, the first few thousand characters;
        the editor always works from the full text)."""
        class_id, _ = _ctx(runtime)
        f = _class_file(file_id, class_id)
        if f is None:
            return _err(f"file {file_id} is not in this class")
        text = full_text(file_id)
        shown = text if limit is None or len(text) <= limit else (
            text[:limit] + f"\n[... {len(text) - limit} more characters; the editor sees the full document]")
        return json.dumps({"file_id": f.file_id, "title": f.title, "file_name": f.original_name, "unit": f.unit,
                           "doc_type": f.doc_type, "status": f.status, "version": f.version, "dates": f.dates,
                           "chars": len(text), "text": shown})

    return read_file


@tool
def list_assignments(runtime: ToolRuntime) -> str:
    """The class's assignments with due dates and descriptions.  Points are shown but read-only."""
    class_id, _ = _ctx(runtime)
    with connect() as conn:
        rows = conn.execute(
            """SELECT assignment_id, assignment_name, type, due_date, description, max_points
               FROM assignments WHERE class_id = ? ORDER BY due_date""", (class_id,)).fetchall()
    return json.dumps([dict(r) for r in rows])


def _known_events(class_id: int) -> dict[str, list[str]]:
    """date -> labels of everything already scheduled (document dates + assignment due dates)."""
    events: dict[str, list[str]] = {}
    for f in library.list_files(class_id):
        for d in f.dates:
            if d.get("date"):
                events.setdefault(d["date"][:10], []).append(f"{d.get('label') or 'event'} ({f.title or f.original_name})")
    with connect() as conn:
        for r in conn.execute("SELECT assignment_name, due_date FROM assignments WHERE class_id = ?", (class_id,)):
            if r["due_date"]:
                events.setdefault(r["due_date"][:10], []).append(f"{r['assignment_name']} due (assignment)")
    return {k: sorted(set(v)) for k, v in events.items()}


@tool
def shift_dates(dates: list[str], days: int, runtime: ToolRuntime, skip_weekends: bool = True) -> str:
    """Deterministic date math: move each YYYY-MM-DD date by `days` (7 = one week later,
    -7 = one week earlier).  With skip_weekends, a weekend result moves to the next Monday.
    Reports the weekday and anything already scheduled on each new date.  Use the result as
    date_changes for draft_revision."""
    class_id, _ = _ctx(runtime)
    events = _known_events(class_id)
    moving = set()
    for s in dates:
        try:
            moving.add(_parse_day(s).isoformat())
        except ValueError:
            pass
    out = []
    for s in dates:
        try:
            old = _parse_day(s)
        except ValueError:
            out.append({"old": s, "error": "not a YYYY-MM-DD date"})
            continue
        new, note = old + timedelta(days=days), None
        if skip_weekends and new.weekday() >= 5:
            monday = new + timedelta(days=7 - new.weekday())
            note = f"{new.isoformat()} is a {_WEEKDAYS[new.weekday()]}; moved to Monday {monday.isoformat()}"
            new = monday
        conflicts = [] if new.isoformat() in moving else events.get(new.isoformat(), [])
        out.append({"old": old.isoformat(), "new": new.isoformat(), "old_weekday": _WEEKDAYS[old.weekday()],
                    "new_weekday": _WEEKDAYS[new.weekday()], "note": note, "already_on_new_date": conflicts})
    return json.dumps(out)


# ---------------------------------------------------------------- drafts
def _shift_label_dates(dates: list[dict[str, Any]], changes: list[dict[str, str]]) -> list[dict[str, Any]]:
    m = {c["old"]: c["new"] for c in changes}
    return [{**d, "date": m.get((d.get("date") or "")[:10], d.get("date"))} for d in dates]


def _clean_changes(raw: list[Any] | None) -> list[dict[str, str]]:
    out = []
    for c in raw or []:
        c = dict(c)
        out.append({"old": _parse_day(c["old"]).isoformat(), "new": _parse_day(c["new"]).isoformat()})
    return out


def save_draft(*, class_id: int, thread_id: str | None, base_file_id: int, instructions: str,
               date_changes: list[dict[str, str]], new_text: str, applied: list[dict], failed: list[dict],
               warnings: list[str], summary: str, editor: str, usage: EditorResult | None) -> dict[str, Any]:
    """Store the revision as a DRAFT version (+ its .docx) and record it in material_revisions."""
    base = library.get_file(base_file_id)
    assert base is not None
    root = base.version_of or base.file_id
    with connect() as conn:
        version = conn.execute("SELECT COALESCE(MAX(version), 1) + 1 FROM library_files WHERE file_id = ? OR version_of = ?",
                               (root, root)).fetchone()[0]
        root_row = conn.execute("SELECT original_name FROM library_files WHERE file_id = ?", (root,)).fetchone()
        base_row = conn.execute("SELECT stored_path FROM library_files WHERE file_id = ?", (base_file_id,)).fetchone()
    stem = re.sub(r" \(v\d+\)$", "", Path(root_row["original_name"]).stem)
    rel = Path(str(class_id)) / "materials" / f"{root}_v{version}_{re.sub(r'[^A-Za-z0-9._-]+', '_', stem)}.docx"
    layout = write_docx(FILES_DIR / rel, new_text, base=FILES_DIR / base_row["stored_path"], edits=applied)

    with connect() as conn:
        # A newer draft of the same document in the same run replaces the older one.
        family_ids = [r["file_id"] for r in _family(conn, root)]
        if thread_id:
            conn.execute(
                f"""UPDATE material_revisions SET status = 'superseded'
                    WHERE thread_id = ? AND status = 'draft' AND base_file_id IN ({','.join('?' * len(family_ids))})""",
                (thread_id, *family_ids))
        draft_id = conn.execute(
            """INSERT INTO library_files (class_id, original_name, stored_path, mime_type, title, doc_type, unit, summary,
                                          dates_json, label_confidence, label_source, extract_method, status, version,
                                          version_of, created_by)
               SELECT class_id, ?, ?, ?, title, doc_type, unit, summary, ?, label_confidence, label_source, 'text',
                      'draft', ?, ?, 'agent:materials'
               FROM library_files WHERE file_id = ?""",
            (f"{stem} (v{version}).docx", rel.as_posix(), DOCX_MIME,
             json.dumps(_shift_label_dates(base.dates, date_changes)), version, root, base_file_id),
        ).lastrowid
        conn.executemany("INSERT INTO library_chunks (file_id, chunk_idx, page, text) VALUES (?, ?, NULL, ?)",
                         [(draft_id, i, t) for i, t in enumerate(split_exact(new_text))])
        conn.execute(
            """INSERT INTO material_revisions (thread_id, class_id, base_file_id, draft_file_id, instructions, date_changes,
                                               edits_json, failed_json, warnings_json, summary, editor, input_tokens,
                                               output_tokens, latency_ms, docx_layout)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (thread_id, class_id, base_file_id, draft_id, instructions, json.dumps(date_changes), json.dumps(applied),
             json.dumps(failed), json.dumps(warnings), summary, editor,
             usage.input_tokens if usage else None, usage.output_tokens if usage else None,
             usage.latency_ms if usage else None, layout))
    return {"draft_file_id": draft_id, "version": version, "replaces": base_file_id, "docx": layout}


def _draft(runtime: ToolRuntime, file_id: int, instructions: str, date_changes: list[dict[str, str]],
           produce: Callable[[str, str], tuple[str, list[dict], list[dict], str, str, EditorResult | None]],
           editor_label: str) -> str:
    class_id, thread_id = _ctx(runtime)
    f = _class_file(file_id, class_id)
    if f is None:
        return _err(f"file {file_id} is not in this class")
    if f.status in ("draft", "archived"):
        with connect() as conn:
            cur = _current_of(conn, f.version_of or f.file_id)
        hint = f"; the current version is file {cur['file_id']}" if cur else ""
        return _err(f"file {file_id} is a {f.status} version, not the current one{hint}")
    text = full_text(file_id)
    title = f.title or f.original_name
    new_text, applied, failed, summary, notes, usage = produce(title, text)
    warnings, errors = check_revision(text, new_text, date_changes)
    short_failed = [{"find": x.get("find", "")[:160], "error": x["error"]} for x in failed]
    if not applied or errors:
        return _err("no draft saved: " + "; ".join(errors or ["none of the edits could be applied"]),
                    failed_edits=short_failed, editor_notes=notes)
    saved = save_draft(class_id=class_id, thread_id=thread_id, base_file_id=file_id, instructions=instructions,
                       date_changes=date_changes, new_text=new_text, applied=applied, failed=failed,
                       warnings=warnings, summary=summary or f"Revised {title}.", editor=editor_label, usage=usage)
    return json.dumps({**saved, "title": title, "summary": summary, "edits_applied": len(applied),
                       "failed_edits": short_failed, "warnings": warnings, "editor_notes": notes,
                       "diff": unified_preview(text, new_text)})


def make_draft_revision(mode: Mode, editor: Editor | None) -> Any:
    if mode == "solo":
        @tool
        def draft_revision(file_id: int, edits: list[EditIn], summary: str, runtime: ToolRuntime,
                           date_changes: list[DateChange] | None = None) -> str:
            """Save a revised DRAFT of one document from your exact find/replace edits.  Students
            can't see drafts.  Returns the draft id, a short diff, and any edits that didn't apply."""
            changes = _clean_changes(date_changes)

            def produce(title: str, text: str):
                new_text, applied, failed = apply_edits(text, [dict(e) for e in edits])
                return new_text, applied, failed, summary, "", None

            return _draft(runtime, file_id, summary, changes, produce, "planner")

        return draft_revision

    assert editor is not None

    @tool
    def draft_revision(file_id: int, instructions: str, runtime: ToolRuntime,
                       date_changes: list[DateChange] | None = None) -> str:
        """Hand ONE document to the editor (a separate model that sees the full text) with precise
        instructions; it saves a revised DRAFT version.  Students can't see drafts.  Pass the
        shift_dates output as date_changes when dates move.  Returns the draft id, a short diff,
        and any edits that failed or look wrong."""
        changes = _clean_changes(date_changes)

        def produce(title: str, text: str):
            res = editor.edit(title=title, text=text, instructions=instructions, date_changes=changes)
            new_text, applied, failed = apply_edits(text, res.edits)
            retry = [x for x in failed if "point values" not in x["error"]]
            if retry and editor.label != "offline":  # one self-correction round with the exact errors
                res2 = editor.edit(title=title, text=new_text, instructions=instructions, date_changes=changes,
                                   failed=retry)
                new_text, applied2, failed2 = apply_edits(new_text, res2.edits)
                applied += applied2
                failed = [x for x in failed if x not in retry] + failed2
                res.input_tokens += res2.input_tokens
                res.output_tokens += res2.output_tokens
                res.latency_ms += res2.latency_ms
                res.calls += 1
                res.notes = " ".join(n for n in (res.notes, res2.notes) if n)
            return new_text, applied, failed, res.summary, res.notes, res

        return _draft(runtime, file_id, instructions, changes, produce, editor.label)

    return draft_revision


# ---------------------------------------------------------------- consequential (HITL)
@tool
def apply_revision(draft_file_id: int, runtime: ToolRuntime) -> str:
    """Make a draft the current version of its document and archive the version it replaces.
    CONSEQUENTIAL: pauses for the teacher's approval."""
    class_id, _ = _ctx(runtime)
    with connect() as conn:
        rev = conn.execute("SELECT * FROM material_revisions WHERE draft_file_id = ? AND class_id = ?",
                           (draft_file_id, class_id)).fetchone()
        d = conn.execute("SELECT * FROM library_files WHERE file_id = ? AND class_id = ?",
                         (draft_file_id, class_id)).fetchone()
        if rev is None or d is None:
            return _err(f"no draft {draft_file_id} in this class")
        if rev["status"] != "draft" or d["status"] != "draft":
            return _err(f"draft {draft_file_id} is {rev['status']}; only a pending draft can be applied")
        base = conn.execute("SELECT status FROM library_files WHERE file_id = ?", (rev["base_file_id"],)).fetchone()
        if base is None or base["status"] not in ("filed", "needs_review"):
            current = _current_of(conn, d["version_of"])
            return _err(f"stale draft: file {rev['base_file_id']} is no longer the current version"
                        + (f" (file {current['file_id']} is)" if current else "") + "; draft again from the current version")
        root = d["version_of"]
        archived = [r["file_id"] for r in _family(conn, root) if r["status"] in ("filed", "needs_review")]
        conn.execute("UPDATE library_files SET status = 'archived' WHERE (file_id = ? OR version_of = ?) "
                     "AND status IN ('filed', 'needs_review')", (root, root))
        conn.execute("UPDATE library_files SET status = 'filed' WHERE file_id = ?", (draft_file_id,))
        conn.execute("UPDATE material_revisions SET status = 'applied', decided_at = ? WHERE draft_file_id = ?",
                     (now_iso(), draft_file_id))
    library.index_file(draft_file_id)  # semantic search for the new version (keyword search is automatic)
    return json.dumps({"applied": draft_file_id, "version": d["version"], "archived": archived})


def normalize_due(new: str, existing: str | None) -> str:
    """'2026-11-19' -> '2026-11-19T23:59:00.000Z', keeping the assignment's current time of day."""
    s = new.strip()
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", s):
        _parse_day(s)
        time_part = existing[10:] if existing and len(existing) > 10 and existing[10] == "T" else "T23:59:00.000Z"
        return s + time_part
    datetime.fromisoformat(s.replace("Z", "+00:00"))  # raises ValueError if it isn't a date
    return s


@tool
def update_assignment(assignment_id: int, runtime: ToolRuntime, due_date: str | None = None,
                      description: str | None = None) -> str:
    """Change an assignment's due date (YYYY-MM-DD) and/or description.  Points and grades can't
    be changed.  CONSEQUENTIAL: pauses for the teacher's approval (they may edit it)."""
    class_id, thread_id = _ctx(runtime)
    with connect() as conn:
        a = conn.execute("SELECT * FROM assignments WHERE assignment_id = ? AND class_id = ?",
                         (assignment_id, class_id)).fetchone()
        if a is None:
            return _err(f"assignment {assignment_id} is not in this class")
        sets, params, after = [], [], {}
        if due_date:
            try:
                after["due_date"] = normalize_due(due_date, a["due_date"])
            except ValueError:
                return _err(f"'{due_date}' is not a date (use YYYY-MM-DD)")
            sets.append("due_date = ?")
            params.append(after["due_date"])
        if description is not None:
            after["description"] = description
            sets.append("description = ?")
            params.append(description)
        if not sets:
            return _err("nothing to update")
        before = {k: a[k] for k in after}
        conn.execute(f"UPDATE assignments SET {', '.join(sets)} WHERE assignment_id = ?", (*params, assignment_id))
        conn.execute("""INSERT INTO material_assignment_changes (thread_id, class_id, assignment_id, before_json, after_json)
                        VALUES (?, ?, ?, ?, ?)""",
                     (thread_id, class_id, assignment_id, json.dumps(before), json.dumps(after)))
    return json.dumps({"updated": assignment_id, "name": a["assignment_name"], "before": before, "after": after})


def make_tools(mode: Mode, editor: Editor | None) -> list[Any]:
    return [list_files, search_library, make_read_file(mode), list_assignments, shift_dates,
            make_draft_revision(mode, editor), apply_revision, update_assignment]

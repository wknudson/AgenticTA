from __future__ import annotations

import json
import uuid
from datetime import date
from typing import Any, Literal

from fastapi import Depends, HTTPException, Query
from pydantic import BaseModel, Field, field_validator, model_validator

from app.shared import checkin as ck
from app.shared.agent_router import make_router, require_models
from app.shared.db import connect
from app.shared.student_auth import checkin_for_student, current_student

from .agent import NoCourseMaterial, runner
from .validation import validate_items
from . import editing
from . import package as pkg
from .agent import build_agent
from .extract import NotEnoughMaterial

router = make_router("games")


# ---------------------------------------------------------------- teacher: unit package
class UnitPackageIn(BaseModel):
    class_id: int
    # Source material: a whole Library unit (unchanged), specific files (library_file_ids), or
    # both. At least one is required (checked below).
    unit: str | None = Field(default=None, min_length=1)
    library_file_ids: list[int] | None = Field(
        default=None, description="pick specific Library files as the source material instead of (or along with) a whole unit")
    lesson_date: date
    due_date: str | None = Field(default=None, description="YYYY-MM-DD or ISO time; default: the day before, 23:59")
    # The teacher's own calendar day for the due date. An ISO due time is in UTC, so 11:59 PM
    # in Utah is already the next day; the calendar entry should be on the teacher's day.
    due_day: date | None = None
    title: str | None = Field(default=None, max_length=200)
    tutor_mode: Literal["hints_only", "answer_after_tries"] = "hints_only"
    tutor_reveal_after: int = Field(default=2, ge=1, le=10)
    mastery_threshold: float = Field(default=0.8, gt=0, le=1)
    mc_count: int = Field(default=4, ge=0, le=12)
    explain_count: int = Field(default=2, ge=0, le=6)
    card_count: int = Field(default=10, ge=4, le=30)
    offline: bool = False
    # Module concept (publish wires these into assignments.ai_params for the tutor).
    learning_goal: str | None = Field(default=None, max_length=2000)
    tutor_instructions: str | None = Field(default=None, max_length=4000)

    @field_validator("mastery_threshold", mode="before")
    @classmethod
    def percent_is_fine_too(cls, v):  # 80 -> 0.8
        return v / 100 if isinstance(v, (int, float)) and 1 < v <= 100 else v

    @model_validator(mode="after")
    def some_questions(self):
        if self.mc_count + self.explain_count < 1:
            raise ValueError("Ask for at least one check-in question.")
        if not (self.unit or self.library_file_ids):
            raise ValueError("Give a unit or at least one library_file_ids.")
        try:
            self.due_date = pkg.normalize_due(self.due_date, self.lesson_date)
        except ValueError as exc:
            raise ValueError("due_date must be YYYY-MM-DD or an ISO date-time.") from exc
        return self


@router.post("/unit-package")
def create_unit_package(body: UnitPackageIn):
    """Build the games + check-in for a Library unit, a specific set of picked files, or both
    together (their sources are combined, de-duplicated by file), save them as a draft and send
    ONE approval (publish_unit_package). Real models when the games agent has keys, else (or
    with offline=true) the deterministic no-AI generator -- same fallback whichever way the
    source material was picked."""
    with connect() as conn:
        if conn.execute("SELECT 1 FROM classes WHERE class_id = ?", (body.class_id,)).fetchone() is None:
            raise HTTPException(404, "Class not found")
    file_ids = sorted(set(body.library_file_ids or []))
    unit = (body.unit or "").strip()
    sources, seen, waiting, skipped = [], set(), 0, []
    if unit:
        from_unit, waiting = pkg.unit_sources(body.class_id, unit)
        for s in from_unit:
            if s.file_id not in seen:
                sources.append(s)
                seen.add(s.file_id)
    if file_ids:
        from_files, skipped = pkg.file_sources(body.class_id, file_ids)
        for s in from_files:
            if s.file_id not in seen:
                sources.append(s)
                seen.add(s.file_id)
    if not sources:
        if unit and file_ids:
            raise HTTPException(409, f"Neither \"{unit}\" nor the selected file(s) have any filed text to build from.")
        if unit:
            hint = (f" {waiting} file(s) in this unit are waiting for review in the Library; confirm them first."
                    if waiting else " File notes, slides or readings under this unit in the Library first.")
            raise HTTPException(409, f"\"{unit}\" has no filed text to build from.{hint}")
        raise HTTPException(409, "The selected file(s) have no filed text to build from. Pick files that have "
                            "been reviewed and filed in the Library.")
    label = unit or (body.title or "").strip() or "the selected files"
    settings = {
        "title": (body.title or "").strip() or f"{label} practice + check-in",
        "lesson_date": body.lesson_date.isoformat(), "due_date": body.due_date,
        "due_day": (body.due_day.isoformat() if body.due_day else (body.due_date or "")[:10]),
        "tutor_mode": body.tutor_mode, "tutor_reveal_after": body.tutor_reveal_after,
        "mastery_threshold": body.mastery_threshold, "mc_count": body.mc_count,
        "explain_count": body.explain_count, "card_count": body.card_count, "offline": body.offline,
        "source_file_ids": file_ids, "learning_goal": (body.learning_goal or "").strip(),
        "tutor_instructions": (body.tutor_instructions or "").strip(),
    }
    thread_id = f"games-{uuid.uuid4().hex[:12]}"
    graph = build_agent()
    try:
        out = runner.run({"class_id": body.class_id, "unit": unit, "file_ids": file_ids, "settings": settings,
                          "offline": body.offline}, class_id=body.class_id, thread_id=thread_id, graph=graph)
    except NotEnoughMaterial as exc:
        raise HTTPException(409, str(exc)) from exc
    package_id = graph.get_state({"configurable": {"thread_id": thread_id}}).values.get("package_id")
    p = pkg.get_package(package_id) if package_id else None
    return {**out, "package_id": package_id, "summary": pkg.summary(p) if p else None}


class DraftEmptyIn(BaseModel):
    class_id: int
    title: str | None = Field(default=None, max_length=200)


@router.post("/modules/draft-empty")
def draft_empty_module(body: DraftEmptyIn):
    """'Create it myself': a brand-new blank module -- no AI call, no source material yet, empty
    settings/questions and three empty games (flashcards, matching, fill_in) the teacher builds
    from scratch with the existing draft editor (PATCH /unit-package/{id}, same as a generated
    draft). No approval yet: an empty module can't be published, so the teacher sends it for
    approval with POST /unit-package/{id}/submit once it has content and dates.
    Returns {status: "draft", package_id, activity_ids, summary, missing}."""
    with connect() as conn:
        if conn.execute("SELECT 1 FROM classes WHERE class_id = ?", (body.class_id,)).fetchone() is None:
            raise HTTPException(404, "Class not found")
    title = (body.title or "").strip() or "Untitled module"
    package_id, activity_ids = pkg.new_empty_package(body.class_id, title)
    p = pkg.get_package(package_id)
    return {"status": "draft", "package_id": package_id, "activity_ids": activity_ids,
            "summary": pkg.summary(p), "missing": pkg.package_problems(p)}


def _pending_publish_approval(package_id: int) -> bool:
    with connect() as conn:
        return conn.execute(
            "SELECT 1 FROM approvals WHERE agent = 'games' AND status = 'pending' "
            "AND action_name = 'publish_unit_package' AND json_extract(action_args, '$.package_id') = ?",
            (package_id,)).fetchone() is not None


@router.post("/unit-package/{package_id}/submit")
def submit_unit_package(package_id: int):
    """Send a draft module for approval: files the ONE publish_unit_package approval (args
    {class_id, package_id}, same graph step and resumer as POST /unit-package) only when the
    package has content and dates. 404 unknown, 409 when it isn't a draft or is already waiting
    for approval, 422 {message, missing: [...]} when something is missing.
    Returns {status: "waiting_for_approval", thread_id, approval_groups, package_id, summary}."""
    p = pkg.get_package(package_id)
    if p is None:
        raise HTTPException(404, "Unit package not found")
    if p["status"] != "draft":
        raise HTTPException(409, f"This module is already {p['status']}.")
    if _pending_publish_approval(package_id):
        raise HTTPException(409, "This module is already waiting for approval.")
    missing = pkg.package_problems(p)
    if missing:
        raise HTTPException(422, {"message": "This module isn't ready to submit.", "missing": missing})
    thread_id = f"games-{uuid.uuid4().hex[:12]}"
    out = runner.run({"class_id": p["class_id"], "package_id": package_id},
                     class_id=p["class_id"], thread_id=thread_id, graph=build_agent())
    return {**out, "package_id": package_id, "summary": pkg.summary(p)}


@router.get("/unit-package/by-assignment/{assignment_id}")
def get_unit_package_for_assignment(assignment_id: int):
    """The package a published check-in was built from (the teacher's check-in page shows it)."""
    with connect() as conn:
        row = conn.execute("SELECT package_id FROM unit_packages WHERE assignment_id = ? ORDER BY package_id DESC LIMIT 1",
                           (assignment_id,)).fetchone()
    p = pkg.get_package(row["package_id"]) if row else None
    if p is None:
        raise HTTPException(404, "No unit package for this assignment")
    return p


@router.get("/unit-package/{package_id}")
def get_unit_package(package_id: int):
    """Teacher preview: games (with sources), check-in questions with answers and rubrics."""
    p = pkg.get_package(package_id)
    if p is None:
        raise HTTPException(404, "Unit package not found")
    return p


# ---------------------------------------------------------------- teacher: edit a draft (editing.py)
# Loose types on purpose: the rules are checked in editing.py so the teacher gets one readable
# 422 message ("Question 2: mark which option is the right answer.") instead of a pydantic list.
class OptionEditIn(BaseModel):
    text: str | None = None
    correct: bool = False


class QuestionEditIn(BaseModel):
    text: str | None = None
    kind: str | None = None
    options: list[OptionEditIn] | None = None
    answer: str | None = None
    rubric: str | None = None
    source: str | None = None


class ActivityEditIn(BaseModel):
    activity_id: int
    items: list[dict[str, Any]]


class SettingsEditIn(BaseModel):
    title: str | None = None
    lesson_date: str | None = None
    due_date: str | None = None
    due_day: str | None = None
    tutor_mode: str | None = None
    tutor_reveal_after: int | None = None
    mastery_threshold: float | None = None
    learning_goal: str | None = None
    tutor_instructions: str | None = None
    source_file_ids: list[int] | None = None


class PackageEditIn(BaseModel):
    questions: list[QuestionEditIn] | None = Field(default=None, description="the full list, in order")
    activities: list[ActivityEditIn] | None = Field(default=None, description="per game: its full item list")
    settings: SettingsEditIn | None = None


def _edit_errors(fn, *args, **kwargs):
    try:
        return fn(*args, **kwargs)
    except editing.NotFound as exc:
        raise HTTPException(404, str(exc)) from exc
    except editing.Conflict as exc:
        raise HTTPException(409, str(exc)) from exc
    except editing.EditError as exc:
        raise HTTPException(422, str(exc)) from exc


@router.patch("/unit-package/{package_id}")
def edit_unit_package(package_id: int, body: PackageEditIn):
    """Edit a draft before approving it: questions, game items (existing item_ids are kept, new
    items get fresh ids) and/or settings. 422 on a broken rule, 409 once it isn't a draft.
    Returns {package, warnings} (warnings = the deterministic draft checks)."""
    return _edit_errors(
        editing.apply_edits, package_id,
        questions=[q.model_dump() for q in body.questions] if body.questions is not None else None,
        activities=[a.model_dump() for a in body.activities] if body.activities is not None else None,
        settings=body.settings.model_dump(exclude_unset=True) if body.settings is not None else None)


class RegenerateIn(BaseModel):
    kind: Literal["question", "item"]
    index: int | None = Field(default=None, description="kind=question: 0-based question index")
    activity_id: int | None = None
    item_id: str | None = None
    offline: bool | None = Field(default=None, description="default: the package's own offline setting")


@router.post("/unit-package/{package_id}/regenerate")
def regenerate_unit_package_part(package_id: int, body: RegenerateIn):
    """Replace one question or one game item with a new one of the same kind (model when the
    games agent has keys, else / on any model error the next unused no-AI candidate; 409 when
    there's none left). Returns {package, warnings, replaced, generated_by, note}."""
    return _edit_errors(editing.regenerate, package_id, kind=body.kind, index=body.index,
                        activity_id=body.activity_id, item_id=body.item_id, offline=body.offline)


# ---------------------------------------------------------------- teacher: single activity
class RunIn(BaseModel):
    class_id: int
    topic: str = Field(min_length=1, max_length=160, pattern=r"\S")
    kind: Literal["flashcards", "matching", "fill_in"] = "flashcards"


class OfflineCreateIn(BaseModel):
    class_id: int
    topic: str = Field(min_length=1, max_length=160, pattern=r"\S")
    kind: Literal["flashcards", "matching", "fill_in"] = "flashcards"
    items: list[dict[str, str]] = Field(min_length=2, max_length=40)

@router.post("/run")
def run(body: RunIn):
    require_models("games", "generator", "reviewer")
    try:
        return runner.run({"class_id": body.class_id, "topic": body.topic, "kind": body.kind}, class_id=body.class_id)
    except NoCourseMaterial as exc:
        raise HTTPException(409, str(exc)) from exc


@router.post("/demo")
def demo(class_id: int = Query(...), topic: str = "Unit 3 cells"):
    """Offline: canned items, keyword 'reviewer', real graph + real approval step.
    (For the flipped-classroom package without keys: POST /unit-package with offline=true.)"""
    return runner.run({"class_id": class_id, "topic": topic, "kind": "flashcards", "offline": True}, class_id=class_id)


@router.post("/activities/offline")
def create_offline_activity(body: OfflineCreateIn):
    """Create a teacher-authored flashcard draft without API calls; approval still gates publishing."""
    try:
        normalized = validate_items(body.items, body.kind)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    with connect() as conn:
        if conn.execute("SELECT 1 FROM classes WHERE class_id = ?", (body.class_id,)).fetchone() is None:
            raise HTTPException(404, "Class not found.")
    return runner.run({"class_id": body.class_id, "topic": body.topic.strip(), "kind": body.kind,
                       "offline": True, "supplied_items": normalized}, class_id=body.class_id)


@router.get("/activities")
def activities(class_id: int, status: str | None = None):
    """Teacher preview (all) or the student game list (status=published)."""
    sql, params = "SELECT * FROM study_activities WHERE class_id = ? AND package_id IS NULL", [class_id]
    if status:
        sql += " AND status = ?"
        params.append(status)
    with connect() as conn:
        rows = [dict(r) for r in conn.execute(sql + " ORDER BY created_at DESC", params).fetchall()]
    for r in rows:
        r["items"] = json.loads(r.pop("items_json"))
        r["review"] = json.loads(r.pop("review_json") or "[]")
    return {"activities": rows}


# ---------------------------------------------------------------- teacher: one student's results
class StudentActivityResult(BaseModel):
    """One study_activities row, aggregated for a single student (not across the whole class).
    is_correct in study_activity_responses holds only the latest answer per item, so
    items_mastered is "mastered right now", not "ever correct"."""
    activity_id: int
    title: str
    kind: str
    unit: str | None
    assignment_id: int | None = Field(description="Set when this game belongs to a check-in's unit package")
    created_at: str
    items_total: int = Field(description="Cards in the activity")
    items_answered: int = Field(description="Distinct cards this student has answered at least once")
    items_mastered: int = Field(description="Of those answered, latest answer correct")
    items_missed: int = Field(description="Of those answered, latest answer still wrong")
    accuracy: float | None = Field(description="items_mastered / items_answered, 0-1; null if unanswered")


class StudentGameScoreResult(BaseModel):
    """One game_scores row (check-in practice scoring: points earned and streaks)."""
    assignment_id: int
    unit: str | None
    points: int
    current_streak: int
    best_streak: int
    answers: int
    unlocked_at: str | None
    started_at: str
    updated_at: str


class StudentGameResultsOut(BaseModel):
    student_id: int
    class_id: int
    unit: str | None = None
    start_date: date | None = None
    end_date: date | None = None
    activities: list[StudentActivityResult]
    scores: list[StudentGameScoreResult]


@router.get("/students/{student_id}/results", response_model=StudentGameResultsOut)
def student_game_results(
    student_id: int,
    class_id: int = Query(...),
    unit: str | None = Query(default=None, description="Filter to one Library unit"),
    start_date: date | None = Query(default=None, description="Only answers/scores on or after this day"),
    end_date: date | None = Query(default=None, description="Only answers/scores on or before this day"),
):
    """Standalone practice-game results for one student: per-activity mastery/accuracy
    (study_activity_responses) plus check-in game scoring (game_scores), for the Class
    workspace's student profile. Plain facts from stored data, grouped by student instead of
    the per-item-across-all-students aggregate in GET /api/teacher/classes/{id}/games/{id}/insights
    (backend/routes/teacher.ts) -- no AI interpretation here; that belongs to Teaching Improvements.
    Read-only."""
    with connect() as conn:
        if conn.execute("SELECT 1 FROM classes WHERE class_id = ?", (class_id,)).fetchone() is None:
            raise HTTPException(404, "Class not found")
        if conn.execute("SELECT 1 FROM students WHERE student_id = ?", (student_id,)).fetchone() is None:
            raise HTTPException(404, "Student not found")

        # study_activities: everything this student answered at least once, filtered to this class
        # (and optionally one unit / date range on when they answered).
        sql = (
            "SELECT sa.activity_id, sa.title, sa.kind, sa.unit, sa.assignment_id, sa.created_at, "
            "       sa.items_json, "
            "       COUNT(sar.response_id) AS items_answered, "
            "       COALESCE(SUM(sar.is_correct), 0) AS items_mastered "
            "FROM study_activities sa "
            "JOIN study_activity_responses sar "
            "  ON sar.activity_id = sa.activity_id AND sar.student_id = ?"
        )
        params: list[Any] = [student_id]
        if start_date:
            sql += " AND sar.answered_at >= ?"
            params.append(f"{start_date.isoformat()}T00:00:00.000Z")
        if end_date:
            sql += " AND sar.answered_at <= ?"
            params.append(f"{end_date.isoformat()}T23:59:59.999Z")
        sql += " WHERE sa.class_id = ?"
        params.append(class_id)
        if unit:
            sql += " AND sa.unit = ?"
            params.append(unit)
        sql += " GROUP BY sa.activity_id ORDER BY sa.created_at DESC"
        activity_rows = conn.execute(sql, params).fetchall()

        activities_out = []
        for r in activity_rows:
            items_total = len(json.loads(r["items_json"] or "[]"))
            answered = int(r["items_answered"])
            mastered = int(r["items_mastered"])
            activities_out.append(StudentActivityResult(
                activity_id=r["activity_id"], title=r["title"], kind=r["kind"], unit=r["unit"],
                assignment_id=r["assignment_id"], created_at=r["created_at"],
                items_total=items_total, items_answered=answered, items_mastered=mastered,
                items_missed=answered - mastered,
                accuracy=(mastered / answered) if answered else None,
            ))

        # game_scores: check-in practice scoring, scoped to this class's assignments.
        score_sql = (
            "SELECT gs.assignment_id, a.unit, gs.points, gs.current_streak, gs.best_streak, "
            "       gs.answers, gs.unlocked_at, gs.started_at, gs.updated_at "
            "FROM game_scores gs "
            "JOIN assignments a ON a.assignment_id = gs.assignment_id "
            "WHERE gs.student_id = ? AND a.class_id = ?"
        )
        score_params: list[Any] = [student_id, class_id]
        if unit:
            score_sql += " AND a.unit = ?"
            score_params.append(unit)
        if start_date:
            score_sql += " AND gs.updated_at >= ?"
            score_params.append(f"{start_date.isoformat()}T00:00:00.000Z")
        if end_date:
            score_sql += " AND gs.updated_at <= ?"
            score_params.append(f"{end_date.isoformat()}T23:59:59.999Z")
        score_sql += " ORDER BY gs.updated_at DESC"
        score_rows = conn.execute(score_sql, score_params).fetchall()
        scores_out = [StudentGameScoreResult(**dict(r)) for r in score_rows]

    return StudentGameResultsOut(
        student_id=student_id, class_id=class_id, unit=unit, start_date=start_date, end_date=end_date,
        activities=activities_out, scores=scores_out,
    )


# ---------------------------------------------------------------- student: practice
@router.get("/practice/{assignment_id}")
def practice(assignment_id: int, student_id: int = Depends(current_student)):
    """The check-in's published games (student fields only), this student's progress and stats."""
    a = checkin_for_student(student_id, assignment_id)
    with connect() as conn:
        rows = conn.execute("SELECT activity_id, kind, title, items_json FROM study_activities "
                            "WHERE assignment_id = ? AND status = 'published' ORDER BY activity_id",
                            (assignment_id,)).fetchall()
        progress = ck.item_progress(conn, student_id, assignment_id)
        stats = ck.practice_stats(conn, student_id, assignment_id)
    acts = [{"activity_id": r["activity_id"], "kind": r["kind"],
             "title": f"{a['assignment_name']} {pkg.KIND_TITLES.get(r['kind'], r['kind'])}",
             "items": pkg.student_items(r["kind"], json.loads(r["items_json"] or "[]"))} for r in rows]
    return {
        "assignment": {"assignment_id": a["assignment_id"], "title": a["assignment_name"], "unit": a["unit"],
                       "lesson_date": a["lesson_date"], "due_date": a["due_date"]},
        "activities": [x for x in acts if x["items"]],
        "progress": progress,
        "stats": stats,
        "replay_gap": ck.REPLAY_GAP,
    }


class PracticeAnswerIn(BaseModel):
    activity_id: int
    item_id: str = Field(min_length=1, max_length=64)
    correct: bool


@router.post("/practice/{assignment_id}/answer")
def practice_answer(assignment_id: int, body: PracticeAnswerIn, student_id: int = Depends(current_student)):
    """One game answer (the browser decides right/wrong: it's practice, not a test)."""
    checkin_for_student(student_id, assignment_id, writing=True)
    try:
        with connect() as conn:
            return ck.record_practice_answer(conn, student_id, assignment_id, body.activity_id, body.item_id,
                                             body.correct)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc

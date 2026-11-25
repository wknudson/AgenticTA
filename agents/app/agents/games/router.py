from __future__ import annotations

import json

from fastapi import HTTPException, Query
from pydantic import BaseModel, Field
from typing import Literal

from app.shared.agent_router import make_router, require_models
from app.shared.db import connect

from .agent import NoCourseMaterial, runner
from .validation import validate_items

router = make_router("games")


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
    """Offline: canned items, keyword 'reviewer', real graph + real approval step."""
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
    sql, params = "SELECT * FROM study_activities WHERE class_id = ?", [class_id]
    if status:
        sql += " AND status = ?"
        params.append(status)
    with connect() as conn:
        rows = [dict(r) for r in conn.execute(sql + " ORDER BY created_at DESC", params).fetchall()]
    for r in rows:
        r["items"] = json.loads(r.pop("items_json"))
        r["review"] = json.loads(r.pop("review_json") or "[]")
    return {"activities": rows}

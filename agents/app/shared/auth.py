"""Validate Express sessions and authorize agent resources before any agent runs."""
from __future__ import annotations

import os
import re
from dataclasses import dataclass

import httpx
from fastapi import Depends, HTTPException, Request

from .db import connect


@dataclass(frozen=True)
class Actor:
    role: str
    user_id: int


async def authenticate(request: Request) -> Actor:
    authorization = request.headers.get("authorization", "")
    if not authorization.lower().startswith("bearer ") or len(authorization.split()) != 2:
        raise HTTPException(401, "Sign in to access the agents service.")
    base = os.getenv("AGENTICTA_AUTH_URL", f"http://127.0.0.1:{os.getenv('PORT', '3001')}")
    try:
        async with httpx.AsyncClient(timeout=5, trust_env=False) as client:
            response = await client.post(f"{base.rstrip('/')}/api/auth/agent-session",
                                         headers={"Authorization": authorization})
        if response.status_code == 401:
            raise HTTPException(401, "Invalid or expired session. Sign in again.")
        response.raise_for_status()
        data = response.json()
        if not isinstance(data, dict) or data.get("role") not in {"teacher", "student", "admin"} or type(data.get("user_id")) is not int or data["user_id"] <= 0:
            raise ValueError("Invalid identity response")
        return Actor(data["role"], data["user_id"])
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(503, "Session verification is unavailable. Ensure the backend is running.") from exc


def require_class(actor: Actor, class_id: int) -> None:
    with connect() as conn:
        row = conn.execute("SELECT teacher_id FROM classes WHERE class_id = ?", (class_id,)).fetchone()
        if row is None:
            raise HTTPException(404, "Class not found.")
        if actor.role == "admin" or (actor.role == "teacher" and row["teacher_id"] == actor.user_id):
            return
        if actor.role == "student" and conn.execute(
            "SELECT 1 FROM student_classes WHERE student_id = ? AND class_id = ? AND status = 'active'",
            (actor.user_id, class_id),
        ).fetchone():
            return
    raise HTTPException(403, "You do not have access to this class.")


async def authorize_request(request: Request, actor: Actor = Depends(authenticate)) -> None:
    path = request.url.path.rstrip("/")
    if actor.role == "student":
        allowed = {
            "/agents/scheduler/events": {"GET"},
            "/agents/scheduler/calendar.ics": {"GET"},
            "/agents/scheduler/term": {"GET"},
            "/agents/games/practice/{assignment_id}": {"GET"},
            "/agents/games/practice/{assignment_id}/answer": {"POST"},
            "/agents/tutor/checkin/{assignment_id}": {"GET"},
            "/agents/tutor/checkin/{assignment_id}/answer": {"POST"},
            "/agents/tutor/checkin/{assignment_id}/fix": {"POST"},
            "/agents/tutor/checkin/{assignment_id}/chat": {"POST"},
            "/agents/tutor/checkin/{assignment_id}/chat/{question_id}": {"GET"},
        }
        permitted = any(
            request.method in methods and re.fullmatch(
                re.sub(r"\{\w+\}", r"[0-9]+", template), path
            )
            for template, methods in allowed.items()
        )
        if not permitted:
            raise HTTPException(403, "This action requires a teacher session.")
        if path.endswith("/events") and request.query_params.get("status") != "published":
            raise HTTPException(403, "Students can access only published events.")
    body = {}
    content_type = request.headers.get("content-type", "")
    if "application/json" in content_type and await request.body():
        try:
            parsed = await request.json()
            body = parsed if isinstance(parsed, dict) else {}
        except ValueError:
            raise HTTPException(422, "Invalid JSON body.")
    elif "multipart/form-data" in content_type:
        body = dict(await request.form())

    class_ids = []
    for raw in [*request.query_params.getlist("class_id"), body.get("class_id")]:
        if raw is not None:
            try:
                if isinstance(raw, bool) or str(int(raw)) != str(raw) or int(raw) <= 0:
                    raise ValueError()
                class_ids.append(int(raw))
            except (TypeError, ValueError):
                raise HTTPException(422, "Invalid class ID.")
    # Resolve IDs from the database, never from caller-supplied ownership claims.
    resources = {"file_id": ("library_files", "file_id"), "approval_id": ("approvals", "approval_id"),
                 "insight_id": ("misconception_insights", "insight_id"),
                 "assignment_id": ("assignments", "assignment_id"),
                 "package_id": ("unit_packages", "package_id"),
                 "event_id": ("calendar_events", "event_id"),
                 "revision_id": ("material_revisions", "revision_id")}
    with connect() as conn:
        for parameter, (table, column) in resources.items():
            if parameter not in request.path_params:
                continue
            row = conn.execute(f"SELECT class_id FROM {table} WHERE {column} = ?",
                               (request.path_params[parameter],)).fetchone()
            if row is None:
                raise HTTPException(404, "Resource not found.")
            if row["class_id"] is None:
                if actor.role != "admin":
                    raise HTTPException(403, "This action requires an administrator.")
            else:
                class_ids.append(row["class_id"])
    if len(set(class_ids)) > 1:
        raise HTTPException(403, "Resource does not belong to the requested class.")
    if class_ids:
        require_class(actor, class_ids[0])
    elif actor.role != "admin" and not (request.method == "GET" and
            (path == "/agents/health" or path.endswith(("/info", "/ping")))):
        raise HTTPException(403, "Choose a class you own for this action.")


def validate_approval_edit(original: dict, edited: dict) -> dict:
    """An edit changes content, never the target class or resource IDs."""
    result = {**edited}
    for key in original.keys() | edited.keys():
        if key.endswith(("_id", "_ids")):
            if key in edited and edited[key] != original.get(key):
                raise HTTPException(403, "Approval edits cannot change resource IDs.")
            if key in original:
                result[key] = original[key]
    return result

"""Student sessions are verified by Express; local JWT helpers support offline tests."""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from datetime import datetime, timezone
from typing import Any

from fastapi import Depends, HTTPException

from .auth import Actor, authenticate

from .db import connect

DEV_SECRET = secrets.token_hex(32)  # Process-local test token fallback


def _secret() -> bytes:
    return (os.getenv("STUDENT_JWT_SECRET") or os.getenv("JWT_SECRET") or DEV_SECRET).encode()


def _b64decode(part: str) -> bytes:
    return base64.urlsafe_b64decode(part + "=" * (-len(part) % 4))


def _b64encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


class InvalidToken(Exception):
    pass


def verify_student_token(token: str) -> int:
    """Return the student id, or raise InvalidToken."""
    try:
        header_b64, payload_b64, sig_b64 = token.split(".")
        header = json.loads(_b64decode(header_b64))
        payload = json.loads(_b64decode(payload_b64))
        signature = _b64decode(sig_b64)
    except (ValueError, json.JSONDecodeError) as exc:
        raise InvalidToken("malformed token") from exc
    if header.get("alg") != "HS256":  # never accept "none" or an algorithm we didn't sign with
        raise InvalidToken("unexpected algorithm")
    expected = hmac.new(_secret(), f"{header_b64}.{payload_b64}".encode(), hashlib.sha256).digest()
    if not hmac.compare_digest(expected, signature):
        raise InvalidToken("bad signature")
    if "exp" in payload and time.time() >= float(payload["exp"]):
        raise InvalidToken("expired")
    if payload.get("role") != "student" or not isinstance(payload.get("studentId"), int):
        raise InvalidToken("not a student token")
    return payload["studentId"]


def issue_student_token(student_id: int, ttl_seconds: int = 3600) -> str:
    """For tests and offline demos only; real tokens come from Express (/api/auth/student/login)."""
    now = int(time.time())
    header = _b64encode(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
    payload = _b64encode(json.dumps({"role": "student", "studentId": student_id, "iat": now,
                                     "exp": now + ttl_seconds}).encode())
    sig = _b64encode(hmac.new(_secret(), f"{header}.{payload}".encode(), hashlib.sha256).digest())
    return f"{header}.{payload}.{sig}"


def current_student(actor: Actor = Depends(authenticate)) -> int:
    """Use the same verified identity as the service authorization dependency."""
    if not isinstance(actor, Actor) or actor.role != "student":
        raise HTTPException(401, "A student session is required")
    return actor.user_id


def _past(iso: str | None) -> bool:
    if not iso:
        return False
    try:
        due = datetime.fromisoformat(iso.replace("Z", "+00:00"))
    except ValueError:
        return False
    if due.tzinfo is None:
        due = due.replace(tzinfo=timezone.utc)
    return datetime.now(timezone.utc) > due


def checkin_for_student(student_id: int, assignment_id: int, *, writing: bool = False) -> dict[str, Any]:
    """The check-in assignment row, after checking the student may use it.

    404 if it isn't a check-in, 403 if the student isn't enrolled, and 403 for writes after
    the due date (same rule as Express's ensureStudentCanAccess). Reading stays allowed after
    the due date so students can see what they did.
    """
    with connect() as conn:
        row = conn.execute("SELECT * FROM assignments WHERE assignment_id = ? AND mode = 'checkin'",
                           (assignment_id,)).fetchone()
        if row is None:
            raise HTTPException(404, "Check-in not found")
        # Removing a student from a class sets status 'inactive'; they lose access (same as Express).
        enrolled = conn.execute("SELECT 1 FROM student_classes WHERE student_id = ? AND class_id = ? "
                                "AND LOWER(TRIM(status)) = 'active'", (student_id, row["class_id"])).fetchone()
    if not enrolled:
        raise HTTPException(403, "You are not enrolled in this class")
    if writing and _past(row["due_date"]):
        raise HTTPException(403, "This check-in can no longer be changed because the due date has passed.")
    return dict(row)

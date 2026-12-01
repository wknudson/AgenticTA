"""Aggregate practice evidence locally; a low score suggests review, not a diagnosis."""
from __future__ import annotations

import json
from collections import defaultdict
from typing import Any

from app.shared.db import connect

MODEL_USED = "games:latest-outcomes-v1"


def collect(class_id: int, assignment_id: int | None = None) -> list[dict[str, Any]]:
    sql = """SELECT a.activity_id, a.kind, a.items_json, r.student_id, r.item_index, r.is_correct
             FROM study_activities a JOIN study_activity_responses r ON r.activity_id = a.activity_id
             JOIN student_classes sc ON sc.class_id = a.class_id AND sc.student_id = r.student_id
             WHERE a.class_id = ? AND a.status = 'published' AND sc.status = 'active'"""
    params = [class_id]
    if assignment_id is not None:
        sql += " AND a.assignment_id = ?"
        params.append(assignment_id)
    groups = defaultdict(lambda: {"total": 0, "incorrect": 0, "students": set(), "prompts": [], "kinds": set()})
    with connect() as conn:
        rows = conn.execute(sql, params).fetchall()
    item_cache = {}
    for row in rows:
        if row["activity_id"] not in item_cache:
            try:
                item_cache[row["activity_id"]] = json.loads(row["items_json"])
            except (ValueError, TypeError):
                item_cache[row["activity_id"]] = []
        items = item_cache[row["activity_id"]]
        if not isinstance(items, list) or not 0 <= row["item_index"] < len(items):
            continue
        item = items[row["item_index"]]
        if not isinstance(item, dict) or not isinstance(item.get("front"), str):
            continue
        concept = str(item.get("concept") or item["front"]).strip()[:160]
        key = concept.casefold()
        group = groups[key]
        group["concept"] = concept
        group["total"] += 1
        group["kinds"].add(row["kind"])
        if not row["is_correct"]:
            group["incorrect"] += 1
            group["students"].add(row["student_id"])
            if item["front"] not in group["prompts"] and len(group["prompts"]) < 3:
                group["prompts"].append(item["front"])
    signals = []
    for key, group in sorted(groups.items()):
        # Latest outcomes only: replaying the same item cannot manufacture evidence.
        if group["incorrect"] < 3 or len(group["students"]) < 2 or group["incorrect"] / group["total"] < 0.5:
            continue
        description = "incorrect answers or requests for more practice"
        if group["kinds"] == {"flashcards"}:
            description = "self-reported requests for more practice"
        signals.append({
            "topic": f"Practice review: {group['concept']}", "evidence_count": group["incorrect"],
            "examples": group["prompts"],
            "suggestion": {
                "explanation": f"{group['incorrect']} of {group['total']} latest item responses indicate {description} across {len(group['students'])} learners. Check understanding before drawing conclusions.",
                "material_update": f"Review the explanation and a worked example for {group['concept']}.",
                "reteaching_activity": "Use a short explanation-and-practice activity, then check with a new item.",
                "supporting_student_count": len(group["students"]),
                "evidence_source": "game_practice", "responses": group["total"],
            },
        })
    return signals


def refresh(class_id: int, assignment_id: int | None = None) -> list[dict[str, Any]]:
    # Imported here to share redaction without a module import cycle.
    from .pipeline import _student_names, scrub
    signals = collect(class_id, assignment_id)
    names = _student_names(class_id)
    for signal in signals:
        signal["topic"] = scrub(signal["topic"], names)
        signal["examples"] = [scrub(text, names) for text in signal["examples"]]
        signal["suggestion"] = {k: scrub(v, names) if isinstance(v, str) else v for k, v in signal["suggestion"].items()}
    with connect() as conn:
        existing = conn.execute("""SELECT insight_id, topic, status FROM misconception_insights
            WHERE class_id = ? AND assignment_id IS ? AND model_used = ?""",
            (class_id, assignment_id, MODEL_USED)).fetchall()
        by_topic = {row["topic"]: row for row in existing}
        current = {signal["topic"] for signal in signals}
        for row in existing:
            if row["status"] == "new" and row["topic"] not in current:
                conn.execute("UPDATE misconception_insights SET status = 'resolved' WHERE insight_id = ?", (row["insight_id"],))
        for signal in signals:
            values = (signal["evidence_count"], json.dumps(signal["examples"]), json.dumps(signal["suggestion"]))
            prior = by_topic.get(signal["topic"])
            if prior:
                if prior["status"] in {"new", "resolved"}:
                    conn.execute("""UPDATE misconception_insights SET evidence_count = ?, examples_json = ?,
                        suggestion = ?, status = 'new' WHERE insight_id = ?""", (*values, prior["insight_id"]))
            else:
                conn.execute("""INSERT INTO misconception_insights
                    (class_id, assignment_id, topic, evidence_count, examples_json, suggestion, model_used)
                    VALUES (?, ?, ?, ?, ?, ?, ?)""", (class_id, assignment_id, signal["topic"], *values, MODEL_USED))
    return signals

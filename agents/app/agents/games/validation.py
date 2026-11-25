"""Deterministic checks shared by authoring and the publication approval."""
import re
from typing import Any


def validate_items(items: Any, kind: str) -> list[dict[str, Any]]:
    if not isinstance(items, list) or not 1 <= len(items) <= 40:
        raise ValueError("A game needs between 1 and 40 items.")
    normalized = []
    for item in items:
        if not isinstance(item, dict):
            raise ValueError("Each item must be an object with front and back text.")
        front, back = item.get("front"), item.get("back")
        if not all(isinstance(text, str) and 1 <= len(text.strip()) <= 500 for text in (front, back)):
            raise ValueError("Each item needs a prompt and answer of 1 to 500 characters.")
        if kind == "fill_in" and not re.search(r"_{3,}|\[blank\]", front, flags=re.IGNORECASE):
            raise ValueError("Fill-in prompts need a blank written as ___ or [blank].")
        concept = item.get("concept", "")
        if not isinstance(concept, str) or len(concept.strip()) > 160:
            raise ValueError("Concept labels must be text of at most 160 characters.")
        cleaned = {**item, "front": front.strip(), "back": back.strip()}
        if concept.strip():
            cleaned["concept"] = concept.strip()
        else:
            cleaned.pop("concept", None)
        normalized.append(cleaned)
    return normalized


def validate_title(title: Any) -> str:
    if not isinstance(title, str) or not 1 <= len(title.strip()) <= 160:
        raise ValueError("The title must contain 1 to 160 characters.")
    return title.strip()

"""The worker: revises ONE document from the planner's instructions (hierarchical decomposition).

    LLMEditor      the 'editor' model from config.yaml (local ollama qwen2.5:7b), structured output
    OfflineEditor  no model: rewrites the planner's date_changes in place (offline demo, tests)

Each call is its own LangSmith run named "editor: <document title>", nested under the
planner's draft_revision tool call, so the planner's steps and the worker edits show up as
separate steps with their own token counts and latency.
"""
from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Any, Protocol

from langchain_core.messages import HumanMessage, SystemMessage
from langsmith import traceable
from pydantic import BaseModel, Field

from app.shared.llm import get_model, model_spec

from .documents import shift_text_dates
from .prompts import EDITOR_PROMPT


class Edit(BaseModel):
    find: str = Field(description="exact text copied from the document (a whole line or sentence); empty string = append at the end")
    replace: str = Field(description="the complete new text for that span")
    replace_all: bool = Field(description="true only if every occurrence of `find` must change the same way")
    reason: str = Field(description="a few words: why this edit")


class EditorOutput(BaseModel):
    edits: list[Edit] = Field(description="the edits, in document order")
    summary: str = Field(description="one sentence for the teacher: what changed in this document")
    notes: str = Field(description="anything in the instructions you could not do here, or an empty string")


@dataclass
class EditorResult:
    edits: list[dict[str, Any]]
    summary: str
    notes: str = ""
    input_tokens: int = 0
    output_tokens: int = 0
    latency_ms: int = 0
    calls: int = 1
    extra: dict[str, Any] = field(default_factory=dict)


class Editor(Protocol):
    label: str

    def edit(self, *, title: str, text: str, instructions: str, date_changes: list[dict[str, str]],
             failed: list[dict[str, Any]] | None = None) -> EditorResult: ...


def _date_lines(date_changes: list[dict[str, str]]) -> str:
    if not date_changes:
        return "(none)"
    return "\n".join(f"- {c['old']} -> {c['new']}" + (f"  ({c['note']})" if c.get("note") else "")
                     for c in date_changes)


class LLMEditor:
    def __init__(self) -> None:
        spec = model_spec("materials", "editor")
        self.label = f"{spec['provider']}:{spec['model']}"
        self._model = get_model("materials", "editor", timeout=120, max_retries=2).with_structured_output(
            EditorOutput, include_raw=True)

    def edit(self, *, title: str, text: str, instructions: str, date_changes: list[dict[str, str]],
             failed: list[dict[str, Any]] | None = None) -> EditorResult:
        return _llm_edit(self._model, title=title, text=text, instructions=instructions,
                         date_changes=date_changes, failed=failed,
                         langsmith_extra={"name": f"editor: {title}", "metadata": {"editor": self.label}})


@traceable(run_type="chain", name="editor")
def _llm_edit(model: Any, *, title: str, text: str, instructions: str, date_changes: list[dict[str, str]],
              failed: list[dict[str, Any]] | None) -> EditorResult:
    ask = (f"Document title: {title}\n\nInstructions from the planner:\n{instructions}\n\n"
           f"Date changes (old -> new):\n{_date_lines(date_changes)}\n\n")
    if failed:
        problems = "\n".join(f"- find={f.get('find', '')[:200]!r}: {f['error']}" for f in failed)
        ask += ("Some of your edits could not be applied:\n" + problems +
                "\nReturn corrected edits for ONLY those. The document below already contains your other edits.\n\n")
    ask += f"<document>\n{text}\n</document>"
    t0 = time.perf_counter()
    out = model.invoke([SystemMessage(EDITOR_PROMPT), HumanMessage(ask)])
    ms = int((time.perf_counter() - t0) * 1000)
    parsed: EditorOutput | None = out.get("parsed")
    usage = getattr(out.get("raw"), "usage_metadata", None) or {}
    if parsed is None:
        return EditorResult(edits=[], summary="", notes=f"editor output could not be parsed: {out.get('parsing_error')}",
                            input_tokens=usage.get("input_tokens", 0), output_tokens=usage.get("output_tokens", 0),
                            latency_ms=ms)
    return EditorResult(edits=[e.model_dump() for e in parsed.edits], summary=parsed.summary, notes=parsed.notes,
                        input_tokens=usage.get("input_tokens", 0), output_tokens=usage.get("output_tokens", 0),
                        latency_ms=ms)


class OfflineEditor:
    """Stands in for the model in the offline demo: moves the dates it's given, nothing else."""

    label = "offline"

    def edit(self, *, title: str, text: str, instructions: str, date_changes: list[dict[str, str]],
             failed: list[dict[str, Any]] | None = None) -> EditorResult:
        return _offline_edit(title=title, text=text, date_changes=date_changes,
                             langsmith_extra={"name": f"editor: {title}", "metadata": {"editor": "offline"}})


@traceable(run_type="chain", name="editor")
def _offline_edit(*, title: str, text: str, date_changes: list[dict[str, str]]) -> EditorResult:
    t0 = time.perf_counter()
    edits = shift_text_dates(text, date_changes)
    moved = ", ".join(f"{c['old']} -> {c['new']}" for c in date_changes)
    return EditorResult(edits=edits, summary=f"Moved {moved}." if edits else "", calls=1,
                        notes="" if edits else "none of the dates appear in this document",
                        latency_ms=int((time.perf_counter() - t0) * 1000))

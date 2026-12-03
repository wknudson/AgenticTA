# Materials update: owner Logan

**What it does:** turns one teacher instruction ("push Unit 3 back a week; add a section on X") into every file and assignment change it requires, as reviewable diffs the teacher approves or rejects one by one.

**Kind of system:** planner + workers. Pattern: hierarchical task decomposition.

```
teacher instruction
   └─ PLANNER  claude-sonnet-5-5 (create_agent)     decides WHAT changes
        list_files / search_library / read_file / list_assignments → shift_dates
        ├─ draft_revision(file A) → EDITOR qwen2.5:7b (local) ┐  one worker per document, in parallel;
        ├─ draft_revision(file B) → EDITOR qwen2.5:7b (local) ├─ each returns find/replace edits that
        └─ draft_revision(file C) → EDITOR qwen2.5:7b (local) ┘  code applies and checks
        apply_revision × N + update_assignment × M  →  ONE approval group (Approvals tab / this panel)
   └─ final summary for the teacher
```

## Design choices (and why)

| Choice | Why |
|---|---|
| Planner on Sonnet, editors on local qwen2.5:7b | Planning across files needs judgment; applying "move this date" to one document doesn't -- it's one structured-output call per file, not a tool-calling loop, so a small local model is a good fit (and cuts the cost of up to 15 editor jobs/run). The planner only sees 5,000-character previews; editors see the full text. |
| Editors return **find/replace edits**, not rewritten documents | Text the editor didn't touch stays byte-for-byte identical, diffs are small and readable, and an edit that doesn't match fails loudly instead of changing something else. A failed edit gets one self-correction round with the exact error. |
| Date math is a tool (`shift_dates`) | Models don't do date arithmetic; code does. It also flags weekends and dates that already have an event. |
| Deterministic guardrails after every edit | An edit that changes a point value is refused. A draft that would delete 40%+ of a document is refused. A leftover old date or a missing new date becomes a warning for the planner and the teacher. |
| Tools are scoped to the run's class | The class id comes from the run config, never from the model, so a confused prompt can't touch another class. |
| New versions, never overwrites | Drafts are `library_files` rows with `status = 'draft'` (invisible to students and search). Applying archives the old version. The panel has **Revert**, and a draft of a version that's since been replaced is refused as stale. |
| Teacher's `.docx` edited in place | When the original is a `.docx`, the same edits are applied to its paragraphs and table cells, so styles and tables survive (`docx_layout = preserved`). PDFs, slides and text files get a clean generated `.docx` (`rebuilt`). |

**Controls:** `HumanInTheLoopMiddleware` on `apply_revision` (approve/reject) and `update_assignment` (approve/edit/reject), with descriptions generated from the database ("Apply version 2 of 'Syllabus': Moved 2026-11-12 → 2026-11-19"). Also `SummarizationMiddleware` (`solo` mode only, past 60k tokens -- the only mode that reads whole documents with no preview cap; `workers` mode never realistically gets there, so it's skipped there), `ModelCallLimitMiddleware(30)`, `ToolCallLimitMiddleware(draft_revision, 15)` as a cost cap, and the shared `BlockedActionsMiddleware`. Points and grades are out of scope.

## Files
- `agent.py`: middleware stack, modes, `MaterialsRunner` (resumes in the same mode, marks rejected drafts), offline demo planner
- `tools.py`: the planner's tools and guardrails
- `editor.py`: the worker (LLM editor with structured output, plus the offline rule-based editor)
- `documents.py`: exact text, edit application, checks, side-by-side diff, `.docx` output (no model calls)
- `prompts.py`, `router.py`, `schema.sql` (`materials_runs`, `material_revisions`, `material_assignment_changes`)
- UI: `frontend/components/agents/MaterialsPanel.tsx` + `frontend/components/agents/materials/*`
- Tests: `agents/tests/test_materials.py` · Eval: `agents/evals/materials_eval.py`

## API
- `POST /agents/materials/revisions/{file_id}/submit`: queue an existing draft when the planner
  finished without asking for publication. This creates an approval; it does not publish.
  The normal approval endpoint applies or rejects it, including after a service restart.
  Drafts without an approval must be shown as unsubmitted, never approved. Stale drafts and
  duplicate submissions are rejected. `file_id` is the draft's Library file ID.
- `POST /agents/materials/run` `{class_id, instruction, mode: "workers"|"solo"}` starts in the background and returns `thread_id`
- `GET /agents/materials/runs/{thread_id}?class_id=` returns the plan (todos), every step, revisions with side-by-side diffs, assignment changes, and token usage
- `POST /agents/materials/demo?class_id=` offline, no keys: moves the Unit 3 quiz a week in every document that mentions it (run the Library demo first)
- `GET /agents/materials/revisions/{file_id}/docx`, `POST /agents/materials/revisions/{file_id}/revert` (`file_id` = the draft version)
- Every route names its class (`class_id`, or a `file_id` the shared auth check resolves), so a teacher only sees and changes their own classes. Runs started by other agents (the misconception finder's approved recommendations) are recorded too and show up in the panel.

## Evaluation: workers vs solo
```bash
npm run eval:materials -- --repeat 3 --prices <planner_in>,<planner_out>,<editor_in>,<editor_out>
```
This runs three graded cases (move the quiz, move a test earlier, add a section) in both modes on its own database, auto-approves, then scores file recall, unexpected changes, content checks (required/forbidden text, nothing unrelated lost), assignment dates, tokens and wall time. The report goes to `agents/evals/results/`. In LangSmith (project `agentic-ta-materials`), filter by tag `mode:workers` / `mode:solo`. Each editor job is its own `editor: <document>` run under the planner's `draft_revision` call.

## Done when
- [x] one instruction produces correct multi-file changes (offline demo + tests: syllabus, calendar, quiz, and the assignment)
- [x] a rejected diff never applies (`test_rejected_revision_never_applies`)
- [x] the plan and the worker edits are visible as separate steps in LangSmith (planner tool calls, `draft_revision` → `editor: <doc>`)
- [x] UI: instruction box, plan view, side-by-side diff per revision, `.docx` download of new versions
- [ ] run the eval with real keys and put the numbers in the slides

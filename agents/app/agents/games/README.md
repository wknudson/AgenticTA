# Study games

## Product goal
**What it does:** builds a **unit package** for a flipped-classroom check-in (docs/flipped-classroom-plan.md, sections 1-3): three games (flashcards, matching, fill in the blank) plus the check-in questions (multiple choice + "explain why"), all from what the teacher filed under one Library unit. The teacher approves the package once; publishing creates the check-in assignment, its questions, the games and a calendar event. Students then play the games (step 1 of 2) until the mastery bar unlocks the check-in.

Give students short, low-stakes practice with familiar study formats. Use item-level
results to help teachers spot concepts that may need reteaching, with teacher control
over generated content and publication.

## Current starting point

- The LangGraph workflow retrieves course-library chunks, generates structured items with
  source citations, and has a separate configured model review each item for support and clarity.
- Evidence quotes are checked against the cited chunk. When review still rejects items after
  bounded retries, direct approval is disabled; a teacher must edit the set or reject it.
- The teacher panel exposes model generation only when both configured roles report ready;
  manual authoring stays available offline.
- `POST /agents/games/demo?class_id=1` runs the offline workflow with canned cards.
- `POST /agents/games/activities/offline` accepts teacher-authored practice sets and sends
  them through the same approval step without model/API calls.
- The Study games teacher panel can create those offline drafts and preview activities.
- The assignment page lists published class practice sets from the authenticated student API.
- Students can play flashcards, matching pairs, and fill-in-the-blank. The signed token
  supplies the student identity; game results are formative and do not affect grades.
- Matching supports drag and drop, click/tap, and keyboard selection. Stale drag payloads
  from another activity or card are rejected. Replay clears the previous answers.
- Scored answers are checked by the server; flashcards use explicitly labeled self-ratings.
- Authoring, approval, downloads, and teacher insight routes verify signed sessions and
  class ownership. Python checks the Express session via `AGENTICTA_AUTH_URL` (default
  `http://127.0.0.1:3001`). Run both services and sign in again after updating.

## Practice evidence

Teachers can add a concept label to each manual item, then select **Analyze course game
practice** in Insights. This deterministic analysis makes no model calls. A review signal
requires at least three latest incorrect/review outcomes across at least two students,
with at least half of the concept's outcomes indicating difficulty. Replays update the
same student/item outcome; repeated clicks do not multiply evidence. Improved results
resolve a pending signal. These suggest topics to review, not diagnosed misconceptions.
Flashcard-only signals explicitly describe self-reported requests for more practice.

Course analysis includes all published course sets. Assignment-specific analysis includes
only sets explicitly linked to that assignment; the current manual UI creates course sets.
Only correctness/self-rating is stored; submitted free-text answers are not retained.

## Verification without browser control

- `npm run typecheck` and `npm run build`
- `npm run test:games`: grading, enrollment, aggregate access, drag payload validation,
  and a real Express-to-Python publish/play/analysis flow on a temporary database.
- `npm run test:agents`: agent workflows, approval edits, authentication, tool class scope,
  privacy, and evidence thresholds. Tests use isolated data and fake providers.

## Build plan

1. **Offline MVP:** complete the teacher draft flow, approval, and student player for
   flashcards, matching, and fill-in-the-blank using the shared item format.
2. **Learning signal:** add teacher-authenticated aggregates by item and surface cards students
   want to practice again. Do not expose those aggregates through unauthenticated agent routes.
3. **Content generation:** generate cards from retrieved library chunks using structured
   outputs. Each generated item carries a source chunk, exact evidence quote, and concept tag.
4. **Quality controls:** the independent reviewer checks source support and clarity. Rejected
   items are regenerated up to the bounded retry count; failed sets require teacher edits.
5. **Evaluation:** use a fixed, teacher-reviewed dataset to measure item correctness,
   source support, ambiguity, and coverage with and without the reviewer. Report sample
   size and costs; do not treat one run as a quality guarantee.

## Design constraints

- Student answer submission must authenticate through the existing signed student session;
  do not accept a caller-supplied `student_id` as proof of identity.
- Keep game participation low stakes. The first feedback should be formative and aggregated
  for teachers, not used to change assignment grades.
- Misconception suggestions should require repeated evidence across attempts and learners;
  one wrong answer is not enough to label a misconception.
- Do not send student identifiers or chat content to generation or reviewer models.

## Model-backed work remaining

- [x] Implement generator and reviewer structured outputs.
- [x] Stop generation when retrieval finds no course source chunks.
- [x] Add authenticated student play for flashcards, matching, and fill-in-the-blank.
- [x] Add teacher-authenticated aggregate item insights, scoped to classes they own.
- [ ] With model access, measure reviewer benefit and latency/cost on labeled examples. The
  structured model path has not yet been exercised against live providers.
## Unit packages

**Models:** local `qwen2.5:7b` generates (a single structured-output call per attempt; the graph, not the model, owns retries); `claude-sonnet-5-5` reviews on a different, stronger provider so it isn't grading its own work. Both use structured output (Pydantic: `PackageOut`, `ReviewOut` in `models.py`).

**No-AI path:** without keys for both roles, or with `offline: true`, the package comes from the deterministic generator in `extract.py`. It works on real course text (see below) and gives the same package for the same Library text.

## The graph (`agent.py`)

```
unit package:   unit_sources -> draft_package -> review_package --(rejected items, attempts left)--> draft_package
                                                                 +--(enough passed / MAX_ATTEMPTS)--> save_package
                save_package -> request_package_publish  (interrupt: publish_unit_package, approve | reject) -> END
single activity (legacy /run, /demo):  retrieve -> generate -> review -> save_draft -> request_publish -> END
```

One compiled graph holds both flows because `HitlRunner` registers one resumer per agent. `review_package` always runs the deterministic checks (`package.check_draft`: grounded in the unit's text, no answer given away, one right MC option, blanks present...) and, on the model path, the reviewer model too. Rejected items go back to the generator with the reviewer's reason; only the missing items are regenerated. If a model call fails, the package falls back to the no-AI generator (noted in the package's `review.notes`).

> Gotcha already handled: a node that calls `interrupt()` re-runs from the top when it resumes. That's why the DB inserts live in `save_package` / `save_draft`, the nodes before the interrupts, and publishing happens only after the decision.

## Endpoints (`/agents/games`)

| Endpoint | Who | What |
|---|---|---|
| `POST /unit-package` | teacher | `{class_id, unit?, library_file_ids?, lesson_date, due_date?, title?, tutor_mode="hints_only", tutor_reveal_after=2, mastery_threshold=0.8, mc_count=4, explain_count=2, card_count=10, offline=false, learning_goal?, tutor_instructions?}` → `{status:"waiting_for_approval", thread_id, approval_groups, package_id, summary:{flashcards, matching, fill_in, mc, explain, generated_by, tutor_mode_label}}`. Source material: a Library `unit` string (unchanged), specific `library_file_ids:[int]` (the file-picker path), or both together (their sources are unioned, de-duplicated by file). At least one is required. 404 unknown class, 409 no filed text to build from (in the unit, the picked files, or neither) or too few terms (< 4), 422 bad settings (including neither `unit` nor `library_file_ids`). `due_date` (YYYY-MM-DD or ISO) defaults to the day before the lesson, `T23:59:00.000Z`. `mastery_threshold` also accepts a percent (80). `learning_goal`/`tutor_instructions` are optional Module fields wired into the tutor's prompt on publish (see "Module fields" below). |
| `POST /modules/draft-empty` | teacher | "Create it myself": `{class_id, title?}` -> `{status:"draft", package_id, activity_ids, summary, missing}`, with **no AI call and no approval yet**: a brand-new blank `unit_packages` row (empty settings/questions) and one empty game per kind (flashcards, matching, fill_in), so `summary` starts at all zeros and `generated_by: "manual"`. The teacher builds it with the draft editor (`PATCH /unit-package/{id}`), then sends it with `POST /unit-package/{id}/submit`. 404 unknown class. |
| `POST /unit-package/{id}/submit` | teacher | Files the ONE `publish_unit_package` approval (args `{class_id, package_id}`, same graph step `request_package_publish` and resumer as `POST /unit-package`) only when `package.package_problems()` is empty: at least one check-in question or game item, a lesson date and a due date. -> `{status:"waiting_for_approval", thread_id, approval_groups, package_id, summary}`. 404 unknown, 409 not a draft or already waiting for approval, 422 `{detail: {message, missing: [...]}}`. The class is resolved from the package by `shared/auth.py`. |
| `GET /unit-package/{package_id}` | teacher | `{package_id, class_id, unit, status, settings, generated_by, activities:[{activity_id, kind, title, items}], questions:[{text, kind, options?:[{text, correct}], answer?, rubric?, source}], assignment_id, review, created_at}`. Items and questions also carry `source` (file title, or the model's quote). `unit` is `""` for a file-picked-only or empty-draft module; `settings.source_file_ids` lists the picked file ids (`[]` for a whole-unit or empty-draft module). |
| `PATCH /unit-package/{package_id}` | teacher | Edit a **draft** before approving (`editing.py`). Body (all optional): `questions` (the full list, GET's shape: `{text, kind:"choice", options:[{text, correct}]}` or `{text, kind:"explain", answer, rubric}`), `activities:[{activity_id, items:[...]}]` (a game's full item list in the contract shapes; an `item_id` the game already has is kept with its `source`, anything else gets a fresh never-used id like `fc11`), `settings:{title, lesson_date, due_date, due_day, tutor_mode, tutor_reveal_after, mastery_threshold, learning_goal, tutor_instructions}` (a new lesson date without a due date moves the due date to its default). Hard rules → **422** with one readable message: question text; MC ≥ 2 options, none empty, exactly one right; explain has a model answer; fill-in sentence has `____` (3+ underscores are normalized); ≥ 1 question; ≥ 4 practice cards across the games; due ≤ lesson. **409** if not a draft, 404 unknown package. → `{package, warnings:[{target:"question"\|"item"\|"activity", index?, activity_id?, item_id?, label, note}]}`: `check_draft` on the result plus duplicate terms/questions and emptied games, also kept in `review.edit_warnings`. The pending approval's description is refreshed. |
| `POST /unit-package/{package_id}/regenerate` | teacher | `{kind:"question", index}` or `{kind:"item", activity_id, item_id}` (+ `offline?`) → replaces that one with a new one of the same kind and returns `{package, warnings, replaced, generated_by, note}`. Model path (one generator call) when keys are set and the package wasn't drafted offline; on any model error or without keys, the next unused candidate from `extract.candidate_pool` (deterministic; skips current items and everything replaced before, kept in `review.replaced`). Source material follows the same rule as generation: the picked files (`settings.source_file_ids`) when the package was built that way, else the unit. **409** with a friendly message when none is left or the package isn't a draft. Items keep their `item_id`. |
| approval `publish_unit_package` | teacher | args `{class_id, package_id}`. Approve: `assignments` row (`mode='checkin'`, unit, lesson date, tutor settings, threshold, due date, `max_points=10`, type `Homework`, `ai_params`), questions (MC = `multiple_choice` + options, `correct_answer` = the right option id as text, like `backend/routes/classes.ts`; explain = `short_answer` with the model answer as the single `is_correct` option and `explain_rubric`), points split evenly to 10, activities and package → `published` with `assignment_id`, and a published `calendar_events` row `"<title> due"` (kind `assignment_due`, source `unit package`) **only if** the due date is a weekday and, when the class has a term, inside it, not a holiday and under the per-day limit. Otherwise the run output says why it was skipped. Reject: package and activities → `rejected`. `publish()` refuses (ValueError `NotReadyToPublish`) a package with no questions and no game items, or no lesson or due date; resumed from the approval, that is `ResumeFailed(still_waiting=True)`, so the approval stays pending (503 from `/decide`). Works identically whichever endpoint created the draft (`POST /unit-package`, or `POST /modules/draft-empty` + `/submit`): both go through the same `HitlRunner`/`approvals` table, `publish_unit_package` action. |

### Module fields (learning goal + tutor instructions)

`settings.learning_goal` (string) and `settings.tutor_instructions` (string) are optional, settable at creation (`POST /unit-package`, `POST /modules/draft-empty` via a later `PATCH`) or edit (`PATCH /unit-package/{id}`) time. On publish, `package._ai_params()` writes them into `assignments.ai_params` (TEXT) as JSON: `{"learning_goal"?, "instructions"?}` (only the keys that are set; `NULL` when neither is set, same as before this existed). `app/agents/tutor/tutor.py`'s `_ai_params()` reads both this shape and the older plain-instructions-string shape that some assignments may already have, so nothing already reading `ai_params` breaks. `settings.tutor_mode`/`tutor_reveal_after` (unchanged fields) flow into `assignments.tutor_mode`/`tutor_reveal_after` on publish the same way they always have; `summary().tutor_mode_label` gives the frontend copy ("Guided hints" / "More direct support") instead of it hardcoding the mapping.
| `GET /practice/{assignment_id}` | student (Bearer JWT) | `{assignment:{assignment_id, title, unit, lesson_date, due_date}, activities:[{activity_id, kind, title, items}], progress:{"<activity_id>:<item_id>":{times_seen, times_correct, last_correct, box}}, stats, replay_gap}`. Items carry only the contract fields (no sources or review notes). |
| `POST /practice/{assignment_id}/answer` | student | `{activity_id, item_id, correct}` → `record_practice_answer(...)`: stats + `points_awarded, multiplier, level_up, just_unlocked`. 400 unknown card, 401 no/bad token, 403 not enrolled or past due, 404 not a check-in. |
| `POST /run` `{class_id, topic, kind}` | teacher | legacy single activity with the real models (503 without keys) |
| `POST /demo?class_id=1` | teacher | legacy offline demo: canned items, keyword reviewer, real graph + approval |
| `GET /activities?class_id=1[&status=published]` | teacher | standalone activities; package activities use the package and practice endpoints |

**Item shapes** (every item has a stable `item_id`: `fc1..`, `m1..`, `f1..`): flashcards `{item_id, front, back}`, matching `{item_id, term, definition}` (made from the reviewed flashcards with the shortest definitions, up to 8), fill_in `{item_id, sentence (with ____), answer, alternates}`.

## How the no-AI generator finds terms (`extract.py`)

Per sentence, after stripping bullets, numbering and `**bold**`:

| Pattern | Example |
|---|---|
| glossary line (`:`, ` - `, ` – `) | `Hypotonic solution: cell gains water and swells.` |
| table row (header names the columns) | `\| Lipids \| fatty acids and glycerol \| long-term energy \|` |
| `X is/are/means ...` | `Respiration is how cells release energy stored in glucose.` |
| `X <defining verb> ...` (short subject that agrees with the verb) | `Ribosomes build proteins.` / `Nucleus stores DNA and controls the cell.` |
| parentheses | `..., osmosis (water moving across a membrane), ...` |
| slide heading + next line | `The Calvin cycle` / `Happens in the stroma.` |

Quizzes, tests, rubrics, syllabi and schedules are skipped; worksheets and labs only fill in when notes and readings run out. Labels (`Day 1:`, `Analysis:`), questions and blanks are ignored. Terms are deduped, then picked best-pattern first, taking turns between files. Fill-ins blank the term in its own sentence when possible (else `____: definition`), with alternates for irregular plurals and partial answers (`mitochondrion`, `nuclei`, `hypotonic`, `Krebs`). MC = "Which term matches this description?" with 2-3 distractors from the unit's other terms. Explain questions come from sentences with a reason (`because`, `, so`, `which is why`, `This is why`, `which lets`, `X uses Y to Z`), then contrast pairs (`hypotonic / hypertonic`, `prokaryotes / eukaryotes`), then `X: explain what it does and why it matters`. The rubric is always the source sentence(s).

## Files you own
`agents/app/agents/games/*` (`agent.py` graph, `extract.py` no-AI generator, `models.py` model calls, `package.py` checks/save/publish, `editing.py` draft edits + regenerate, `router.py`), `agents/tests/test_unit_package.py`, `agents/tests/test_package_editing.py`, `agents/tests/test_practice_api.py`, `frontend/components/agents/GamesPanel.tsx`, plus the student game player.

## Done when
- [x] real generator and reviewer with structured outputs (`models.py`), with a no-AI fallback
- [x] unit package: games + check-in questions, one approval, publish creates the assignment and calendar event
- [x] student practice endpoints (games progress, points, mastery gate)
- [ ] measured item error rate **with vs without** the reviewer (LangSmith dataset + evaluator)
- [x] students can play published games from the assignment page (frontend)

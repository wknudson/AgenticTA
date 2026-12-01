# Modules workspace

One lesson's module -- source materials, practice games, check-in questions and tutor
configuration -- built and published from one screen, so a teacher never has to visit separate
Games / Assignments / Tutor pages to prepare a lesson.

## Files

- `ModulesWorkspace.tsx` -- the `AGENT_MODULES` panel (wired in `../agents/registry.tsx`). Two
  entry points ("Create it myself" / "Help me create it") converge on a four-tab workspace:
  Source materials, Games & check-in, Tutor settings, Review & publish.
- `api.ts` -- the **only** place that calls the (not-yet-built) `/agents/games/modules/*`
  endpoints. Reconciling the real backend shape later should be a one-file change here.
- `FilePicker.tsx` -- pick specific Library files (not just a whole unit), adapted from the file
  list in `components/agents/LibraryPanel.tsx` (reuses `library/libraryApi.ts` as-is; that part of
  the Library API already exists and needed no assumptions).
- `TutorSettings.tsx` -- the two named tutor modes ("Guided hints" / "More direct support") mapped
  onto the existing backend `tutor_mode` values (`hints_only` / `answer_after_tries`, unchanged),
  plus exactly two more free-text fields: **Learning goal** and **Course context / instructions to
  the tutor**.

## Reused, not rebuilt

The actual "existing editor" for games + check-in questions turned out to live in
`components/checkin/PackageEditor.tsx` / `PackagePreview.tsx` (used today by the 3-step AI flow in
`components/checkin/UnitCheckinEditor.tsx` + `UnitCheckinReview.tsx`), not in `GamesPanel.tsx`
itself -- `GamesPanel.tsx` only contains the legacy single-activity authoring UI (a flat list of
flashcards for one topic), which doesn't fit "games + check-in questions for a module built from
specific files." I made `PackageEditor`/`PackagePreview` pluggable (optional `save` / `regenerate`
/ `loadPackage` props, default to their existing behavior so `GamesPanel`'s and the check-in
flow's current callers are unaffected) so the Modules workspace can reuse the exact same
card/question editing UI against the new module endpoints instead of duplicating ~800 lines of
editor code. A new `hideTutorAndThreshold` prop hides that editor's own (now redundant) tutor-mode
and mastery-threshold controls, since this workspace edits `tutor_mode` / `tutor_reveal_after` only
in the dedicated Tutor settings tab.

The reused editor's Settings section still owns title / lesson date / due date (unchanged,
visible) -- publishing a module creates an assignment, and those are the fields that drive it.

## Backend endpoint assumptions (`api.ts`)

The real endpoints are being built by another team in parallel; these are the shapes I assumed,
closely modeled on the existing unit-package contract (`agents/app/agents/games/README.md`):

- `POST /agents/games/modules/draft-empty {class_id}` -> `{status:"draft", module_id}`.
  Assumed the fresh draft already contains one empty `flashcards`/`matching`/`fill_in` activity
  shell each (so the reused editor's "add card" works immediately) and zero questions.
- `POST /agents/games/modules/draft-assisted {class_id, file_ids, learning_goal, lesson_date,
  due_date?, due_day?, title?, tutor_mode, tutor_reveal_after, mastery_threshold, mc_count,
  explain_count, card_count?, course_context?, offline}` -> same response shape as today's
  `POST /games/unit-package`, plus `module_id`. This is "Help me create it": the existing
  unit-package graph (`agent.py`: `unit_sources -> draft_package -> review_package`), extended to
  accept specific `file_ids` instead of only a unit name.
- `GET /agents/games/modules/{module_id}` -> `{module_id, class_id, status, source_files:
  [{file_id, title}], settings, generated_by, activities, questions, assignment_id, review}`.
  Same shape as `GET /games/unit-package/{id}`, but `source_files` replaces `unit`, and `settings`
  carries two extra free-text fields: `learning_goal`, `course_context`.
- `PATCH /agents/games/modules/{module_id} {file_ids?, questions?, activities?, settings?}` ->
  `{module, warnings}`. Same edit-and-validate contract as `PATCH /games/unit-package/{id}`
  (`editing.py`), with `file_ids` replacing the unit as the way source materials are changed.
- `POST /agents/games/modules/{module_id}/regenerate {kind, index | activity_id+item_id}` ->
  same shape as the existing per-item regenerate endpoint.
- Publishing goes through the **existing approvals flow**, not a new publish endpoint: I assumed
  the draft's approval has `action_name: "publish_module"` and `action_args: {class_id,
  module_id}`, mirroring `publish_unit_package`. `findModuleApproval`/`decideModule` in `api.ts`
  look it up the same way `packageApi.ts` does for unit packages. **If the real action name or arg
  key differs, only `api.ts` needs to change.**
- `assignments.ai_params`: the two tutor free-text fields (`learning_goal`, `course_context`) are
  sent on every create/update call as part of `settings`, on the assumption the backend stores
  them there until the other team's wiring into `ai_params` lands; if they expect a different
  field name or top-level placement, only the `ModuleSettings` shape and the two call sites in
  `ModulesWorkspace.tsx` (`saveTutor`, `createAssistedModuleDraft` call) need updating.

## What I deliberately did not change

- The existing `AGENT_GAMES` tab, `GamesPanel.tsx`, `UnitCheckinEditor.tsx`/`UnitCheckinReview.tsx`
  and the `CHECKINS` view are left in place and untouched (beyond the pluggability props on
  `PackageEditor`/`PackagePreview`, which default to the old behavior). The task describes
  *consolidating* those flows into Modules, but ripping out other teams' in-progress UI and its
  cross-links (e.g. `CHECKIN_NEW`, the Library "make a check-in for this unit" button, assignment
  pages) felt riskier than additive, especially while their backend counterparts are still being
  built in parallel. `AGENT_MODULES` is added alongside them; retiring the older tabs once the real
  module endpoints land is a follow-up.
- Mastery threshold (`mastery_threshold`) is kept at a fixed default (0.8) for modules and isn't
  exposed as its own control anywhere in this workspace -- the task's field list for "Tutor
  settings" was exactly four fields (mode, reveal-after, learning goal, course context), and
  mastery threshold isn't a tutor-settings field in the existing contract either.

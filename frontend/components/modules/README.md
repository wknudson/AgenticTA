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

## List, detail and deep links

The default screen (`ModuleList.tsx`) lists every module in the class:

- **Drafts** (`getCheckinOverview(...).drafts`), marked "Waiting for approval" when a pending
  `publish_unit_package` approval exists for the package, else "Not submitted yet".
- **Check-in modules**: the class's check-ins (`mode: 'checkin'`) in `CheckinRowList` (counts and
  status from the same overview call). Opening one finds its package
  (`GET /games/unit-package/by-assignment/{id}`) and shows the workspace read-only.
- **Practice-only games**: `GET /games/activities` (standalone `study_activities`), with per-item
  practice signals (`fetchTeacherGameInsights`) once published and Approve / Reject while a
  `publish_activity` approval is pending.

A draft with a pending approval opens in the approve-in-place review (`UnitCheckinReview`);
any other module opens in the four-tab workspace.

To open a specific module from another view, call
`rememberModuleSelection(classId, { packageId })` or `rememberModuleSelection(classId, { activityId })`
from `./api.ts`, then navigate to `'AGENT_MODULES'`. The workspace reads and clears it on mount.

## Backend endpoints (`api.ts`)

A module is a unit package (`module_id` = `package_id`):

- `POST /games/modules/draft-empty {class_id, title?}` creates a blank draft (one empty game per
  kind, no questions) and files **no** approval: `{status: "draft", package_id, activity_ids,
  summary, missing}`.
- "Help me create it" uses `POST /games/unit-package` with `library_file_ids`; that path files the
  approval right away, as before.
- `GET` / `PATCH /games/unit-package/{id}` and `POST .../regenerate` read and edit the draft.
- `POST /games/unit-package/{id}/submit` files the one `publish_unit_package` approval (args
  `{class_id, package_id}`). 409 if it isn't a draft or is already waiting; 422
  `{detail: {message, missing: [...]}}` if it has no questions and no game items, or no lesson or
  due date. `moduleProblems()` applies the same rules in the browser so Submit stays disabled
  and lists what's missing. `package.publish()` re-checks on approval; a failed check leaves the
  approval pending.
- Tutor free text is stored as `settings.learning_goal` / `settings.tutor_instructions` (shown
  here as `course_context`) and written to `assignments.ai_params` on publish.

## What I deliberately did not change

- (Later: the `AGENT_GAMES` tab and `GamesPanel.tsx` were removed once Modules replaced them.)
- The existing `UnitCheckinEditor.tsx`/`UnitCheckinReview.tsx`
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

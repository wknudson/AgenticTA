# Class workspace

Consolidates the old Students / Grades / Metrics sub-tabs (`CLASS_INFO`, `GRADES`, `METRICS` in
`ClassTabs.tsx`) into one workspace.

- **Component:** `ClassWorkspace.tsx` (`React.FC<AgentPanelProps>`, same props shape as every
  other agent panel in `components/agents/registry.tsx`).
- **View constant:** `AGENT_CLASS` -- matches the `AGENT_${string}` naming the Nav/Home team uses
  for `AGENT_TABS`. No new `ViewState` union member is needed; it's already covered by the
  `` `AGENT_${string}` `` catch-all in `frontend/types.ts`.
- **Student profile:** `StudentProfile.tsx`, opened from within `ClassWorkspace` (not a separate
  route/view).

## Wiring (not done here -- integration pass)

1. In `components/agents/registry.tsx`, add to `AGENT_TABS`:
   ```ts
   { view: 'AGENT_CLASS', label: 'Class', icon: Users, component: ClassWorkspace,
     blurb: 'Manage the roster and see completion, practice, and check-in results per student.' }
   ```
2. In `components/ClassTabs.tsx`, drop the existing `class` entry (the one with `Students` /
   `Grades` / `Metrics` sub-tabs) and let `AGENT_TABS` supply a single `Class` tab instead (it
   probably wants to stay last, where `class` sits today).
3. `App.tsx`'s `CLASS_INFO` / `GRADES` / `METRICS` view-switch cases, and the standalone
   `ClassInfo` / `TeacherGrades` / `TeacherMetrics` renders there, can be retired once `AGENT_CLASS`
   replaces them. `TeacherGrades` and `TeacherMetrics` are still used as-is by `AdminClassDetail.tsx`
   (admin dashboard) and by `ClassWorkspace` itself -- don't delete those components, just their
   standalone teacher-dashboard view cases.
4. `ClassWorkspace` doesn't currently reuse `ClassInfo.tsx`'s class-metadata editor (rename class,
   change subject/period/room, delete class). That was out of scope for this pass; decide whether
   it belongs inside the new workspace (e.g. a third "Settings" section) or stays a separate flow.

## What's new vs. reused

- **Roster** (add/remove/create students): reuses `StudentPasswordsCard.tsx` wholesale (it already
  had the full add/remove/create-and-add flow plus `AddStudentToClassCard.tsx`).
- **Completion, practice performance, check-in results**: reuses `TeacherGrades.tsx` and
  `TeacherMetrics.tsx` wholesale. Neither is passed `onOpenCheckin` here, so the "Open briefing"
  link (which leads to the misconceptions agent's AI-written narrative) doesn't render inside this
  workspace -- see "AI interpretation" below.
- **Student profile** (`StudentProfile.tsx`): new. Combines:
  - check-in signals (`fetchStudentMetricHistory`, reused),
  - per check-in practice mastery / misses (`getStudentCheckins`, reused),
  - **standalone practice-game results (new)**: `GET /agents/games/students/{student_id}/results`
    (new FastAPI endpoint, `agents/app/agents/games/router.py`), filterable by module (unit) and
    date range. Client wrapper: `getStudentGameResults` in `services/agentsApi.ts`.

## AI interpretation stays out

Per the task brief: recorded performance here (completion %, mastery %, miss counts) is read
straight from stored data, no "why" narrative. That belongs to the Teaching Improvements workspace
(a different team). `StudentProfile.tsx` has a `TODO(integration)` comment marking where a link to
that workspace should go once it exists -- no content was built for it here.

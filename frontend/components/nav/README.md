# Teacher nav consolidation — integration contract

This folder (`TeacherNav.tsx`) and `components/home/TeacherHome.tsx` are the new shared nav
shell and Home page for the teacher dashboard, consolidating today's tab bar

    Home | Library | Calendar | Check-ins | Games | Insights | Materials | Approvals | Class
    (Class = Students / Grades / Metrics, in components/ClassTabs.tsx)

into exactly 6 top-level items:

    Home | Class | Modules | Teaching Improvements | Library | Calendar

Built standalone in this pass — **not** wired into `App.tsx` or `components/agents/registry.tsx`
yet. A later integration pass does that once every workspace team's panel component exists.
This file tells that pass what to expect.

## View constants each workspace's top-level component should use

| Nav item | `ViewState` value | Status | Notes |
|---|---|---|---|
| Home | `HOME` | existing | Already in `types.ts`; now rendered by `TeacherHome.tsx` instead of `ClassHome.tsx`. |
| Class | `CLASS_INFO`, `GRADES`, `METRICS` | existing | Unchanged — same sub-tabs as today's `ClassTabs.tsx` "Class" group. |
| Modules | **`AGENT_MODULES`** | **new** | Consolidates today's Check-ins (`CHECKINS`) + Games (`AGENT_GAMES`): unit packages, practice games, the tutor. Carries "module publish review" (today's unit-package publish approval) inside it — no separate Approvals tab. |
| Teaching Improvements | **`AGENT_TEACHING_IMPROVEMENTS`** | **new** | Consolidates today's Insights (`AGENT_INSIGHTS`) + Materials (`AGENT_MATERIALS`). Carries its own small pending-count badge for whatever's waiting on the teacher there. |
| Library | `AGENT_LIBRARY` | existing | Unchanged. |
| Calendar | `AGENT_SCHEDULER` | existing | Unchanged (label was already "Calendar" in the tab bar). Carries calendar-publish approvals inside it. |

`AGENT_MODULES` and `AGENT_TEACHING_IMPROVEMENTS` already typecheck against `ViewState` in
`types.ts` without any edit there, since it accepts any ``AGENT_${string}`` literal — so no
shared-file change was needed to add them.

## Expected shape of each workspace's top-level component

Match the existing `AgentTab`/`AgentPanelProps` convention in `components/agents/registry.tsx`:

```ts
interface AgentPanelProps {
  classId: number;
  teacherId: number;
  teacherToken?: string;
  // ...plus whatever navigation callbacks that workspace needs (see AgentPanelProps today).
}

type ModulesPanel = React.FC<AgentPanelProps>;
type TeachingImprovementsPanel = React.FC<AgentPanelProps>;
```

When the integration pass wires these in, it should:
1. Add `AGENT_MODULES` and `AGENT_TEACHING_IMPROVEMENTS` entries to `AGENT_TABS` in
   `registry.tsx` (or otherwise register the components `TeacherNav.tsx` already expects).
2. Swap `ClassTabs` for `TeacherNav` and `ClassHome` for `TeacherHome` in `App.tsx`.
3. Feed `TeacherNav`'s `badges` prop real pending counts per item id (`modules`,
   `teaching-improvements`, `calendar`) instead of the heuristic in
   `TeacherHome.tsx`'s `useWorkspaceReviewSignals` (see the TODO there) — ideally each workspace
   grows its own "pending" endpoint rather than everyone sharing `/agents/approvals`.
4. (`GamesPanel` and `MaterialsPanel` are retired.) Decide whether `InsightsPanel`/`ApprovalsInbox` become
   sub-sections of the new Modules/Teaching Improvements panels, or are retired outright — out
   of scope for this pass.

## What's stubbed and why

`TeacherHome.tsx`'s "what needs review" signal and the Modules / Teaching Improvements /
Calendar badge counts are produced by `useWorkspaceReviewSignals`, a placeholder hook that
buckets today's single `GET /agents/approvals` list by `action_name` (`publish_unit_package` →
Modules, `publish_calendar` → Calendar, anything else → Teaching Improvements) because no
per-workspace aggregation endpoint exists yet. This is real data, just coarsely bucketed — swap
it for real per-workspace endpoints once Modules and Teaching Improvements exist.

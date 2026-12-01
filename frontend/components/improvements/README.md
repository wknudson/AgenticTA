# Teaching Improvements workspace

`ImprovementsWorkspace.tsx` (view constant `AGENT_TEACHING_IMPROVEMENTS`) connects today's
Insights, Materials and Approvals flows into one page: student evidence → recurring
difficulty → suggested improvement → draft revision → teacher review → approved update,
plus a cross-agent review queue.

Files:

- `api.ts` — every typed call this workspace makes, including the three endpoints other
  teams are building concurrently (see "Assumed API shapes" below). This is the one file
  to edit once those land for real.
- `ImprovementsWorkspace.tsx` — the page: tabs, data loading/polling, the freeform
  instruction form.
- `InsightThread.tsx` — one misconception "thread": the insight (reusing
  `InsightsPanel.tsx`'s display of `misconception_insights`) plus, once requested, its
  nested draft.
- `DraftReview.tsx` — a drafted revision/assignment change, reviewed as the **second**,
  separate approval (publication). Renders the diff and the assignment-change card.
- `ReviewQueue.tsx` — every pending approval across the class, any agent.

## The two separate approvals

Every misconception suggestion has two independent sign-offs, never combined into one
button:

1. **Approve the suggestion for drafting** — `InsightThread`'s "Approve suggestion &
   request draft". Calls `requestDraft`. Nothing is written to any file yet; this only
   tells the materials agent to draft something.
2. **Approve the revision for publication** — `DraftReview`'s "Approve for publication",
   going through the same `decideApproval` / Approvals safeguards (teacher sign-in check,
   audit history) as `ApprovalsInbox.tsx`. This is what actually changes the file or
   assignment.

## Assumed API shapes

Three endpoints didn't exist yet when this was built (per the task brief, other teams are
building/extending them now). Each is isolated to one function in `api.ts` so reconciling
the real shape is a one-file change.

### `PATCH /agents/misconceptions/insights/{insight_id}/dismiss?class_id=`

Assumed request: no body. Assumed response:

```json
{ "status": "dismissed" }
```

Assumed effect: flips `misconception_insights.status` to `dismissed` (a status this UI
already treats as terminal, same as the existing `resolved` status from game-practice
review). If the real response instead echoes the updated insight row, only
`dismissInsight`'s return type and its one call site in `ImprovementsWorkspace.tsx` need to
change.

### `POST /agents/misconceptions/insights/{insight_id}/request-draft?class_id=`

Assumed to be a rename/successor of the existing `POST .../insights/{id}/draft` endpoint
(`agents/app/agents/misconceptions/router.py`), which already does exactly this today: kicks
off a materials run targeting the suggestion and returns a `RunResult`
(`{status: 'waiting_for_approval', thread_id, approval_groups}` or
`{status: 'done', thread_id, output}`). We reuse that `RunResult` type here. The workspace
reads `thread_id` off the response to start tracking/polling that materials run inline
under the insight's thread.

### `GET /agents/materials/revisions/{revision_id}/diff`

Assumed response:

```json
{
  "revision_id": 123,
  "rows": [
    {
      "kind": "equal | replace | insert | delete",
      "left": { "no": 12, "segs": [{ "t": "unchanged or old text", "c": false }] },
      "right": { "no": 12, "segs": [{ "t": "new text", "c": true }] }
    }
  ],
  "stats": { "changed": 3, "added": 1, "removed": 0 }
}
```

This is exactly the `{ rows: DiffRow[], stats }` shape the materials agent already computes
and embeds on every `Revision` today (see `materialsApi.ts`'s `Revision.diff`, rendered by
the existing `DiffView.tsx` side-by-side component — reused here unchanged). We assumed the
dedicated endpoint exposes the same row/segment structure (one row per line, each side
`{no, segs: [{t, c}]}` where `c` marks a changed span), just reachable without fetching the
whole materials run. If the real endpoint instead returns a flatter list of added/removed/
changed spans (no line rows), translate it to `DiffRow[]` inside `getRevisionDiff` — every
caller already goes through that one function, and `DraftReview.tsx` falls back to the
revision's embedded `diff` if the dedicated call fails, so the page keeps working either way.

**Path mismatch flagged for whoever reconciles this:** the brief's path uses
`revision_id`, but the two revision endpoints that already exist
(`/materials/revisions/{file_id}/docx` and `.../revert`) key by `draft_file_id` instead.
We used `revision_id` as given.

## Review queue

`GET /agents/approvals?class_id=&status=&agent=` already exists
(`agents/app/main.py: list_approvals`) and is what `ApprovalsInbox.tsx` uses today, minus
the `agent` filter (which the route already accepts). The brief says another team is
"confirming/extending" it — most likely to add a ready-made preview string and/or the
owning workspace's view name per row, so clients don't have to guess either. `api.ts`'s
`ReviewQueueApproval` type optimistically reads `preview` / `target_view` if present and
otherwise derives both locally from `(agent, action_name)` via `KIND_BY_ACTION`:

| agent | action_name | kind | links to |
|---|---|---|---|
| materials | `apply_revision` | Material revision | this page |
| materials | `update_assignment` | Assignment change | this page |
| games | `publish_unit_package` / `publish_activity` | Module publication | the Games tab (`AGENT_GAMES`) |
| scheduler | `publish_calendar` | Calendar publication | the Calendar tab (`AGENT_SCHEDULER`) |

Note: this app doesn't have a separate "Modules" workspace yet, so module publications link
to the existing Games tab, the closest current equivalent — update `KIND_BY_ACTION` if/when
one exists.

The Teaching Improvements nav badge (`ClassTabs.tsx`) now reads this same pending-approvals
count (`usePendingApprovals`, unchanged query) instead of the old separate Approvals badge —
see the comment at its call site. The Approvals tab and `ApprovalsInbox.tsx` are untouched
and still reachable directly (several flows navigate straight to `AGENT_APPROVALS` after
publishing a check-in), they just no longer carry their own badge.

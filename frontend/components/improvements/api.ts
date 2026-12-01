/**
 * Typed calls for the Teaching Improvements workspace.
 *
 * This file is deliberately the ONLY place that knows the exact shape of three endpoints
 * that other teams are building/extending concurrently (see the ASSUMED notes on each).
 * When the real shape lands, this is a one-file reconciliation.
 *
 * Everything else here (insights list, misconceptions run, materials run/decide) just
 * re-points at the same endpoints InsightsPanel.tsx / MaterialsPanel.tsx already use, via
 * services/agentsApi.ts and components/agents/materials/materialsApi.ts, so there's one
 * source of truth for those.
 */
import { agentsFetch, type Approval, type RunResult } from '../../services/agentsApi';
import type { DiffRow } from '../agents/materials/materialsApi';

// ---------------------------------------------------------------------------------------
// Misconception insights (agents/app/agents/misconceptions/router.py)
// ---------------------------------------------------------------------------------------

export interface InsightSuggestion {
  explanation: string;
  material_update: string;
  reteaching_activity: string;
  supporting_student_count?: number;
  evidence_source?: string;
}

/** Mirrors InsightsPanel.tsx's local `Insight` type; kept separate so this workspace's
 *  types can evolve (e.g. once `dismissed` is a real status) without touching that panel. */
export interface Insight {
  insight_id: number;
  class_id: number;
  topic: string;
  evidence_count: number;
  examples: string[];
  suggestion: InsightSuggestion;
  model_used: string;
  status: 'new' | 'sent_to_materials' | 'dismissed' | 'resolved' | string;
  created_at: string;
}

export interface InsightRunResult {
  chats_read: number;
  questions_analyzed: number;
  insights_found: number;
  insights_suppressed: number;
  latency_seconds: number;
  game_insights_found?: number;
}

export const listInsights = (classId: number, signal?: AbortSignal) =>
  agentsFetch<{ insights: Insight[] }>(`/misconceptions/insights?class_id=${classId}`, { signal });

/** Course-wide re-analysis, same call InsightsPanel's "Analyze chats locally" button makes. */
export const runInsightAnalysis = (classId: number) =>
  agentsFetch<InsightRunResult>(`/misconceptions/run?class_id=${classId}`, { method: 'POST' });

/**
 * ASSUMED — a backend team is building this now (per the brief, path only, no schema yet):
 *   PATCH /agents/misconceptions/insights/{insight_id}/dismiss?class_id=...
 * Assumed to flip `misconception_insights.status` to 'dismissed' (a status this UI already
 * treats as terminal, matching InsightsPanel's existing `'resolved' | 'dismissed'` handling)
 * and return just a status echo. If it instead returns the updated Insight row, the only
 * change needed is this function's return type and the one call site below.
 */
export const dismissInsight = (insightId: number, classId: number) =>
  agentsFetch<{ status: string }>(`/misconceptions/insights/${insightId}/dismiss?class_id=${classId}`, {
    method: 'PATCH',
  });

/**
 * ASSUMED — another team is building this now; path only, no schema yet:
 *   POST /agents/misconceptions/insights/{insight_id}/request-draft?class_id=...
 * This is the "ask for a draft revision" action (approval step 1: approving the SUGGESTION
 * for drafting, not the eventual file change). The existing POST .../draft endpoint
 * (agents/app/agents/misconceptions/router.py) does exactly this today under the old name,
 * kicking off a materials run and returning a RunResult — we assume request-draft is a
 * rename/successor with the same contract, so we reuse RunResult here. If the real response
 * differs, this function is the only place to fix.
 */
export const requestDraft = (insightId: number, classId: number) =>
  agentsFetch<RunResult>(`/misconceptions/insights/${insightId}/request-draft?class_id=${classId}`, {
    method: 'POST',
  });

// ---------------------------------------------------------------------------------------
// Revision diff (materials team owns; building now)
// ---------------------------------------------------------------------------------------

/**
 * ASSUMED — path from the brief:
 *   GET /agents/materials/revisions/{revision_id}/diff
 * ("a structured list of added/removed/changed spans"). The materials agent already
 * computes and ships an equivalent structure embedded on every Revision today
 * (materialsApi.ts's `Revision.diff: { rows: DiffRow[], stats }`, consumed by
 * components/agents/materials/DiffView.tsx) — rows of {kind, left, right} where each side
 * is {no, segs: [{t, c}]} and `c` marks a changed span. We assume the dedicated endpoint
 * exposes that same row/segment shape (just reachable without the whole run object), so
 * this workspace can reuse DiffView unchanged. If the real response is a flatter
 * added/removed/changed span list instead, translate it to DiffRow[] here — every caller
 * below already goes through this one function.
 *
 * Note: existing revision endpoints (.../docx, .../revert) key by `draft_file_id`, but the
 * brief's path says `revision_id` — we use `revision_id` as given and flag the mismatch for
 * whoever reconciles this.
 */
export interface RevisionDiffResponse {
  revision_id: number;
  rows: DiffRow[];
  stats: { changed: number; added: number; removed: number };
}

export const getRevisionDiff = (revisionId: number, signal?: AbortSignal) =>
  agentsFetch<RevisionDiffResponse>(`/materials/revisions/${revisionId}/diff`, { signal });

// ---------------------------------------------------------------------------------------
// Review queue: every pending approval across the class, any agent.
// ---------------------------------------------------------------------------------------

/**
 * The underlying GET /agents/approvals?class_id=&status=&agent= already exists today
 * (agents/app/main.py: `list_approvals(class_id, status, agent)`) and is what
 * ApprovalsInbox.tsx and services/agentsApi.ts's `listApprovals` use, minus the `agent`
 * filter. The brief says another team is "confirming/extending" it — most likely adding
 * richer fields per row (a ready-made preview string, a target view) so this client
 * doesn't have to guess. We read those optimistically (`preview`, `target_view` below) and
 * fall back to deriving them locally when absent, so this module keeps working either way.
 */
export const listReviewQueue = (opts: { classId: number; status?: string; agent?: string; signal?: AbortSignal }) => {
  const params = new URLSearchParams({ class_id: String(opts.classId) });
  if (opts.status) params.set('status', opts.status);
  if (opts.agent) params.set('agent', opts.agent);
  return agentsFetch<{ approvals: ReviewQueueApproval[] }>(`/approvals?${params.toString()}`, { signal: opts.signal });
};

/** `Approval` plus optional fields a future backend revision may add directly. */
export interface ReviewQueueApproval extends Approval {
  /** Not in the API today — if the backend starts sending a ready preview, prefer it. */
  preview?: string;
  /** Not in the API today — if the backend starts naming the owning workspace, prefer it. */
  target_view?: `AGENT_${string}`;
}

export type ReviewKind = 'Material revision' | 'Assignment change' | 'Module publication' | 'Calendar publication' | 'Other';

/**
 * Local fallback mapping from (agent, action_name) to a teacher-readable kind and the tab
 * that owns deciding it. Module publications (`publish_unit_package` / `publish_activity`,
 * the "games" agent) route to AGENT_GAMES — this app has no separate "Modules" workspace
 * yet, so that's the closest existing tab; calendar publications route to AGENT_SCHEDULER
 * (the "Calendar" tab); everything from the materials agent is decided right here.
 */
const KIND_BY_ACTION: Record<string, { kind: ReviewKind; view: `AGENT_${string}` }> = {
  apply_revision: { kind: 'Material revision', view: 'AGENT_TEACHING_IMPROVEMENTS' },
  update_assignment: { kind: 'Assignment change', view: 'AGENT_TEACHING_IMPROVEMENTS' },
  publish_unit_package: { kind: 'Module publication', view: 'AGENT_GAMES' },
  publish_activity: { kind: 'Module publication', view: 'AGENT_GAMES' },
  publish_calendar: { kind: 'Calendar publication', view: 'AGENT_SCHEDULER' },
};

export function reviewKindOf(a: ReviewQueueApproval): ReviewKind {
  return KIND_BY_ACTION[a.action_name]?.kind ?? 'Other';
}

export function targetViewOf(a: ReviewQueueApproval): `AGENT_${string}` {
  return a.target_view ?? KIND_BY_ACTION[a.action_name]?.view ?? 'AGENT_APPROVALS';
}

/** A short, readable summary of one queued action, for when the backend doesn't send one. */
export function previewOf(a: ReviewQueueApproval): string {
  if (a.preview) return a.preview;
  if (a.description) return a.description;
  const args = a.action_args ?? {};
  switch (a.action_name) {
    case 'apply_revision':
      return `Apply draft file #${args.draft_file_id ?? '?'}`;
    case 'update_assignment':
      return `Change assignment #${args.assignment_id ?? '?'}${args.due_date ? ` → due ${String(args.due_date).slice(0, 10)}` : ''}`;
    case 'publish_calendar':
      return `Publish ${Array.isArray(args.event_ids) ? args.event_ids.length : '?'} calendar event(s)`;
    case 'publish_unit_package':
      return `Publish unit package #${args.package_id ?? '?'}`;
    default:
      return a.action_name.replace(/[_-]+/g, ' ');
  }
}

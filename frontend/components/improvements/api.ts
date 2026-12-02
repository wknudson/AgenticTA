/**
 * Typed calls for the Teaching Improvements workspace.
 *
 * Insights, the misconceptions run and materials runs reuse the same endpoints as
 * services/agentsApi.ts and components/agents/materials/materialsApi.ts.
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

/** One row of GET /misconceptions/insights. */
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

/** Course-wide re-analysis of recent student chats. */
export const runInsightAnalysis = (classId: number) =>
  agentsFetch<InsightRunResult>(`/misconceptions/run?class_id=${classId}`, { method: 'POST' });

/** PATCH /misconceptions/insights/{id}/dismiss: a 'new' insight becomes 'dismissed' (409 otherwise). */
export const dismissInsight = (insightId: number, classId: number) =>
  agentsFetch<{ status: string }>(`/misconceptions/insights/${insightId}/dismiss?class_id=${classId}`, {
    method: 'PATCH',
  });

/**
 * Approval 1 of 2: approve the suggestion for drafting.
 *   POST /misconceptions/insights/{id}/draft?class_id=
 * The backend runs the materials agent with the suggestion as input, sets the insight to
 * 'sent_to_materials' and returns the materials run's RunResult (with its thread_id, which
 * GET /materials/runs/{thread_id} loads). 409 if the insight was already reviewed; 503 if a
 * model isn't configured.
 */
export const requestDraft = (insightId: number, classId: number) =>
  agentsFetch<RunResult>(`/misconceptions/insights/${insightId}/draft?class_id=${classId}`, {
    method: 'POST',
  });

// ---------------------------------------------------------------------------------------
// Revision diff (agents/app/agents/materials/router.py revision_diff)
// ---------------------------------------------------------------------------------------

/**
 * GET /materials/revisions/{revision_id}/diff, keyed by material_revisions.revision_id.
 * Same row/segment shape as the diff embedded on each run Revision, so DiffView renders it.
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

/** GET /approvals?class_id=&status=&agent=: every approval in the class, any agent. */
export const listReviewQueue = (opts: { classId: number; status?: string; agent?: string; signal?: AbortSignal }) => {
  const params = new URLSearchParams({ class_id: String(opts.classId) });
  if (opts.status) params.set('status', opts.status);
  if (opts.agent) params.set('agent', opts.agent);
  return agentsFetch<{ approvals: ReviewQueueApproval[] }>(`/approvals?${params.toString()}`, { signal: opts.signal });
};

export type ReviewQueueApproval = Approval;

export type ReviewKind = 'Material revision' | 'Assignment change' | 'Module publication' | 'Calendar publication' | 'Other';

/**
 * (action_name) -> a teacher-readable kind and the view that decides it. Module publications
 * open Modules; calendar publications open Calendar; materials changes are decided here.
 */
const KIND_BY_ACTION: Record<string, { kind: ReviewKind; view: `AGENT_${string}` }> = {
  apply_revision: { kind: 'Material revision', view: 'AGENT_TEACHING_IMPROVEMENTS' },
  update_assignment: { kind: 'Assignment change', view: 'AGENT_TEACHING_IMPROVEMENTS' },
  publish_unit_package: { kind: 'Module publication', view: 'AGENT_MODULES' },
  publish_activity: { kind: 'Module publication', view: 'AGENT_MODULES' },
  publish_calendar: { kind: 'Calendar publication', view: 'AGENT_SCHEDULER' },
};

export function reviewKindOf(a: ReviewQueueApproval): ReviewKind {
  return KIND_BY_ACTION[a.action_name]?.kind ?? 'Other';
}

export function targetViewOf(a: ReviewQueueApproval): `AGENT_${string}` {
  return KIND_BY_ACTION[a.action_name]?.view ?? 'AGENT_APPROVALS';
}

/** A short, readable summary of one queued action. */
export function previewOf(a: ReviewQueueApproval): string {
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

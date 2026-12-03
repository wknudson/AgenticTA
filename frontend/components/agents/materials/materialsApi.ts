/** Typed calls to the materials-update agent (agents/app/agents/materials/router.py).  Owner: Logan. */
import { agentsFetch, downloadAgentFile } from '../../../services/agentsApi';

export type RunMode = 'workers' | 'solo' | 'offline';
export type RunStatus = 'running' | 'waiting_for_approval' | 'done' | 'error';

export interface MaterialsRunSummary {
  thread_id: string;
  class_id: number;
  instruction: string;
  mode: RunMode;
  status: RunStatus;
  output: string | null;
  error: string | null;
  created_at: string;
  updated_at: string | null;
}

export type Step =
  | { kind: 'message'; text: string }
  | {
      kind: 'tool';
      id: string;
      tool: string;
      args: Record<string, unknown>;
      status: 'pending' | 'done' | 'error' | 'rejected';
      result: string | null;
    };

export interface Segment {
  t: string;
  c: boolean;
}

export interface DiffSide {
  no: number;
  segs: Segment[];
}

export interface DiffRow {
  kind: 'equal' | 'replace' | 'insert' | 'delete';
  left: DiffSide | null;
  right: DiffSide | null;
}

export interface ApprovalRef {
  approval_id: number;
  status: 'pending' | 'approved' | 'edited' | 'rejected';
  allowed_decisions: Array<'approve' | 'edit' | 'reject'>;
}

export interface Revision {
  revision_id: number;
  draft_file_id: number;
  base_file_id: number;
  title: string;
  file_name: string;
  base_file_name: string;
  unit: string | null;
  doc_type: string | null;
  version: number;
  base_version: number;
  /** not_applied: approved, but applying failed (e.g. the document changed since this draft). */
  status: 'draft' | 'applied' | 'rejected' | 'superseded' | 'reverted' | 'not_applied';
  summary: string | null;
  instructions: string;
  date_changes: Array<{ old: string; new: string }>;
  edits: Array<{ find: string; replace: string; reason: string; matched?: string }>;
  failed: Array<{ find: string; replace: string; error: string }>;
  warnings: string[];
  editor: string | null;
  docx_layout: 'preserved' | 'rebuilt' | null;
  usage: { input_tokens: number | null; output_tokens: number | null; latency_ms: number | null };
  approval: ApprovalRef | null;
  diff: { rows: DiffRow[]; stats: { changed: number; added: number; removed: number } };
}

export interface AssignmentChange {
  approval_id: number;
  status: ApprovalRef['status'];
  allowed_decisions: ApprovalRef['allowed_decisions'];
  description: string | null;
  proposed: { assignment_id: number; due_date?: string | null; description?: string | null };
  decision: { type: string; edited_action?: { args: Record<string, unknown> } } | null;
  assignment: { assignment_id: number; assignment_name: string; due_date: string | null; description: string | null; max_points: number } | null;
  before: Record<string, string | null> | null;
  after: Record<string, string | null> | null;
}

export interface Usage {
  input_tokens: number;
  output_tokens: number;
  calls: number;
  latency_ms?: number;
}

export interface MaterialsRun extends MaterialsRunSummary {
  steps: Step[];
  revisions: Revision[];
  assignment_changes: AssignmentChange[];
  pending_approvals: number;
  usage: { planner: Usage; editor: Usage; agent_seconds: number; models: Record<string, string> };
}

export const startRun = (classId: number, instruction: string, mode: 'workers' | 'solo') =>
  agentsFetch<{ thread_id: string; status: RunStatus }>('/materials/run', {
    method: 'POST',
    body: JSON.stringify({ class_id: classId, instruction, mode }),
  });

export const listRuns = (classId: number) =>
  agentsFetch<{ runs: MaterialsRunSummary[] }>(`/materials/runs?class_id=${classId}`);

// class_id on every call: the agents service only lets a teacher act in classes they own.
export const getRun = (threadId: string, classId: number) =>
  agentsFetch<MaterialsRun>(`/materials/runs/${encodeURIComponent(threadId)}?class_id=${classId}`);

export const revertRevision = (draftFileId: number) =>
  agentsFetch<{ reverted: number; current: number }>(`/materials/revisions/${draftFileId}/revert`, { method: 'POST' });

export const submitRevision = (draftFileId: number) =>
  agentsFetch<{ status: string }>(`/materials/revisions/${draftFileId}/submit`, { method: 'POST' });

/** The new version as .docx.  A fetch (not a plain link) so the teacher's session token is sent. */
export const downloadRevisionDocx = (draftFileId: number, fileName: string) =>
  downloadAgentFile(`/materials/revisions/${draftFileId}/docx`, fileName);

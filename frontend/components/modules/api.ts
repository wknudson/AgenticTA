/**
 * Typed client for the Modules workspace (one lesson's source materials + practice games +
 * check-in questions + tutor configuration, created and published from one place).
 *
 * The real backend endpoints under /agents/games/modules/* are being built by another team in
 * parallel. Every network call this feature makes goes through this one file, so reconciling the
 * real shapes later (field renames, nesting, etc.) is a one-file change. See README.md in this
 * folder for the specific assumptions baked into the request/response types below.
 */
import {
  agentsFetch,
  decideApproval,
  listApprovals,
  type Approval,
  type GameItem,
  type PackageQuestion,
  type RunResult,
  type TutorMode,
} from '../../services/agentsApi';
import type {
  EditedPackage,
  PackageEdit,
  PackageEditResult,
  PackageWarning,
  RegenerateResult,
  RegenerateTarget,
} from '../../services/packageApi';

export type { TutorMode };

/** The two teacher-facing tutor modes, mapped onto the existing backend tutor_mode values. */
export const TUTOR_MODE_LABEL: Record<TutorMode, string> = {
  hints_only: 'Guided hints',
  answer_after_tries: 'More direct support',
};

/** Module-level settings. ASSUMPTION: the module entity carries the same scheduling/tutor
 * fields as a unit package (agents/app/agents/games/README.md), plus two new free-text fields
 * (learning_goal, course_context) that a separate team is wiring into assignments.ai_params on
 * publish. We still send them on every create/update call in case the backend expects them from
 * the start rather than only at publish time. */
export interface ModuleSettings {
  title?: string;
  lesson_date?: string; // YYYY-MM-DD
  due_date?: string;    // ISO
  due_day?: string;     // YYYY-MM-DD, teacher's time zone
  tutor_mode: TutorMode;
  tutor_reveal_after: number;
  mastery_threshold: number; // 0-1
  /** Free text: what students should be able to do after this module. */
  learning_goal: string;
  /** Free text: course context / instructions to the tutor. */
  course_context: string;
}

export interface ModuleFileRef {
  file_id: number;
  title: string;
}

export interface ModuleActivity {
  activity_id: number;
  kind: 'flashcards' | 'matching' | 'fill_in' | string;
  title: string;
  items: GameItem[];
}

export type ModuleQuestion = PackageQuestion & { source?: string };

/** GET /agents/games/modules/{module_id}. ASSUMPTION: shaped like GET unit-package, but
 * `source_files` lists the specific Library files chosen (instead of one unit name), and
 * `settings` carries learning_goal/course_context alongside the existing tutor/schedule fields. */
export interface ModulePackage {
  module_id: number;
  class_id: number;
  status: 'draft' | 'published' | 'rejected' | string;
  source_files: ModuleFileRef[];
  settings: ModuleSettings;
  generated_by: string | null;
  activities: ModuleActivity[];
  questions: ModuleQuestion[];
  assignment_id: number | null;
  review?: { edit_warnings?: PackageWarning[] } & Record<string, unknown>;
}

export interface ModuleCreated {
  status: 'waiting_for_approval' | 'draft';
  thread_id?: string;
  approval_groups?: string[];
  module_id: number;
}

/**
 * Path 1, "Create it myself": a truly blank draft, no AI, no files picked yet.
 * ASSUMPTION: POST /agents/games/modules/draft-empty {class_id} -> {status:"draft", module_id}.
 * We also assume the fresh draft already has one empty flashcards/matching/fill_in activity shell
 * each (so the reused games editor can add cards into them) and zero check-in questions.
 */
export const createEmptyModuleDraft = (classId: number) =>
  agentsFetch<ModuleCreated>('/games/modules/draft-empty', {
    method: 'POST',
    body: JSON.stringify({ class_id: classId }),
  });

export interface AssistedModuleRequest {
  class_id: number;
  /** Specific Library files to draft from (the extension over today's "whole unit" picker). */
  file_ids: number[];
  /** Free-text learning goal the teacher states for this module. */
  learning_goal: string;
  lesson_date: string;
  due_date?: string;
  due_day?: string;
  title?: string;
  tutor_mode: TutorMode;
  tutor_reveal_after: number;
  mastery_threshold: number;
  mc_count: number;
  explain_count: number;
  card_count?: number;
  course_context?: string;
  offline: boolean;
}

/**
 * Path 2, "Help me create it": today's 3-step AI flow (agent.py's unit_sources -> draft_package
 * -> review_package graph), extended to accept specific file_ids instead of only a unit, plus a
 * free-text learning goal. ASSUMPTION: POST /agents/games/modules/draft-assisted, same response
 * shape as POST /games/unit-package (status/thread_id/approval_groups) plus `module_id`.
 */
export const createAssistedModuleDraft = (body: AssistedModuleRequest) =>
  agentsFetch<ModuleCreated>('/games/modules/draft-assisted', {
    method: 'POST',
    body: JSON.stringify(body),
  });

export const getModule = (moduleId: number, signal?: AbortSignal) =>
  agentsFetch<ModulePackage>(`/games/modules/${moduleId}`, { signal });

export interface ModuleEdit {
  file_ids?: number[];
  questions?: ModuleQuestion[];
  activities?: Array<{ activity_id: number; items: Array<Partial<GameItem>> }>;
  settings?: Partial<ModuleSettings>;
}

export interface ModuleEditResult {
  module: ModulePackage;
  warnings: PackageWarning[];
}

/** PATCH /agents/games/modules/{module_id}. ASSUMPTION: same edit-and-validate contract as
 * PATCH /games/unit-package/{id} (editing.py), with `file_ids` replacing the unit as the source
 * materials list. */
export const updateModule = (moduleId: number, edit: ModuleEdit) =>
  agentsFetch<ModuleEditResult>(`/games/modules/${moduleId}`, { method: 'PATCH', body: JSON.stringify(edit) });

export interface ModuleRegenerateResult extends ModuleEditResult {
  replaced: RegenerateTarget;
  generated_by: string;
  note: string | null;
}

export const regenerateModulePart = (moduleId: number, target: RegenerateTarget) =>
  agentsFetch<ModuleRegenerateResult>(`/games/modules/${moduleId}/regenerate`, {
    method: 'POST',
    body: JSON.stringify(target),
  });

/**
 * Publishing happens through the existing approvals flow (same mechanism as publish_unit_package):
 * a pending approval is created alongside the draft, and approving/rejecting it is what actually
 * creates the assignment, questions, games, and calendar event. ASSUMPTION: the approval's
 * action_name is "publish_module" with action_args {class_id, module_id}; adjust the filter below
 * if the real name differs.
 */
export async function findModuleApproval(classId: number, moduleId: number): Promise<Approval | null> {
  const { approvals } = await listApprovals(classId, 'pending');
  return approvals.find((a) => a.action_name === 'publish_module' && Number(a.action_args.module_id) === moduleId) ?? null;
}

export async function decideModule(
  classId: number,
  moduleId: number,
  type: 'approve' | 'reject',
  message?: string,
): Promise<{ status: string; result?: RunResult }> {
  const approval = await findModuleApproval(classId, moduleId);
  if (!approval) throw new Error("This module isn't waiting for approval any more. It may have been decided in Approvals.");
  return decideApproval(approval.approval_id, { type, message });
}

export function moduleDecisionOutput(res: { result?: RunResult }): string {
  const out = (res.result as { output?: unknown } | undefined)?.output;
  return typeof out === 'string' ? out : '';
}

// ---------------------------------------------------------------------------------------------
// Adapters: let the Modules workspace reuse the existing games/check-in editor (PackagePreview /
// PackageEditor, components/checkin/*) instead of rebuilding card/question editing UI. Those
// components work against an `EditedPackage` keyed by `package_id`; we map a ModulePackage onto
// that shape (package_id := module_id) and plug our own fetch/save/regenerate functions in.

export function toEditedPackage(m: ModulePackage): EditedPackage {
  return {
    package_id: m.module_id,
    class_id: m.class_id,
    unit: m.source_files.length ? m.source_files.map((f) => f.title).join(', ') : '(no source files chosen yet)',
    status: m.status,
    // ModuleSettings has extra fields (learning_goal, course_context) beyond the reused editor's
    // settings type; the editor only reads the fields it knows about, so a cast is safe here.
    settings: m.settings as unknown as EditedPackage['settings'],
    generated_by: m.generated_by,
    activities: m.activities,
    questions: m.questions,
    assignment_id: m.assignment_id,
    review: m.review,
  };
}

export const loadModuleAsPackage = (moduleId: number, signal?: AbortSignal) =>
  getModule(moduleId, signal).then(toEditedPackage);

export const saveModuleAsPackage = (moduleId: number, edit: PackageEdit): Promise<PackageEditResult> =>
  updateModule(moduleId, edit as ModuleEdit).then((r) => ({ package: toEditedPackage(r.module), warnings: r.warnings }));

export const regenerateModuleAsPackage = (moduleId: number, target: RegenerateTarget): Promise<RegenerateResult> =>
  regenerateModulePart(moduleId, target).then((r) => ({
    package: toEditedPackage(r.module),
    warnings: r.warnings,
    replaced: r.replaced,
    generated_by: r.generated_by,
    note: r.note,
  }));

/**
 * Typed client for the Modules workspace (one lesson's source materials + practice games +
 * check-in questions + tutor configuration, created and published from one place).
 *
 * RECONCILED (integration pass): this workspace was built assuming a dedicated
 * /agents/games/modules/* CRUD surface (GET/PATCH/{id}/regenerate, a "draft-assisted" endpoint,
 * a "publish_module" approval). The Modules *backend* that actually landed instead extended the
 * existing unit-package contract (agents/app/agents/games/router.py, editing.py):
 *   - a "module" IS a unit package; `module_id` below is that package's `package_id`.
 *   - POST /games/modules/draft-empty is the blank-draft path. It files no approval; the teacher
 *     sends the finished draft with POST /games/unit-package/{id}/submit, which files the same
 *     `publish_unit_package` approval a generated draft gets.
 *   - "Help me create it" reuses POST /games/unit-package with `library_file_ids` (added
 *     alongside the existing `unit` field) instead of a separate draft-assisted endpoint.
 *   - reading/editing/regenerating a draft reuses GET/PATCH /games/unit-package/{id} and
 *     POST .../regenerate as-is (services/packageApi.ts) -- no module-specific versions exist.
 *   - the two new free-text tutor fields are `learning_goal` / `tutor_instructions` (not
 *     `course_context`); `source_file_ids` (added to editing.py's settings editor during this
 *     integration pass, since a blank draft needs a way to attach files after creation, which
 *     the backend as merged didn't yet support) is how the Source materials tab's picks are saved.
 * Everything below adapts that real contract back onto the `module_id` / `course_context` /
 * `source_files` vocabulary the rest of this folder's components already use, so only this file
 * changed.
 */
import {
  agentsFetch,
  createUnitPackage,
  listApprovals,
  type Approval,
  type UnitPackageCreated,
  type GameItem,
  type PackageQuestion,
  type TutorMode,
  type UnitPackageRequest,
  type UnitPackageSummary,
} from '../../services/agentsApi';
import {
  decideUnitPackage,
  decisionOutput,
  findPackageApproval,
  updateUnitPackage,
  regeneratePackagePart,
  type EditedPackage,
  type EditableQuestion,
  type PackageEdit,
  type PackageWarning,
  type RegenerateTarget,
} from '../../services/packageApi';
import { listFiles } from '../agents/library/libraryApi';
import { fetchClassAssignments } from '../../services/api';
import type { Assignment } from '../../types';

export type { TutorMode, RegenerateTarget };

/** The two teacher-facing tutor modes, mapped onto the existing backend tutor_mode values. */
export const TUTOR_MODE_LABEL: Record<TutorMode, string> = {
  hints_only: 'Guided hints',
  answer_after_tries: 'More direct support',
};

/** Module-level settings, in this folder's own vocabulary (`course_context`, not the backend's
 * `tutor_instructions`) -- translated in both directions below. */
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
  /** Free text: course context / instructions to the tutor (backend field: tutor_instructions). */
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
  status: 'waiting_for_approval' | 'draft' | string;
  thread_id?: string;
  approval_groups?: string[];
  module_id: number;
  summary?: UnitPackageSummary;
}

/** The raw unit-package GET response's settings bag has whatever keys were set on it; read them
 * defensively since an empty draft starts with a minimal set. */
function rawSettings(p: EditedPackage): Record<string, unknown> {
  return (p.settings ?? {}) as Record<string, unknown>;
}

async function fileTitles(classId: number, fileIds: number[]): Promise<ModuleFileRef[]> {
  if (fileIds.length === 0) return [];
  const { files } = await listFiles(classId).catch(() => ({ files: [] }));
  const byId = new Map(files.map((f): [number, typeof f] => [f.file_id, f]));
  return fileIds.map((file_id) => {
    const f = byId.get(file_id);
    return { file_id, title: f?.title || f?.original_name || `File ${file_id}` };
  });
}

/** Adapt a raw unit-package (GET/PATCH response) into this folder's ModulePackage shape. */
async function toModulePackage(p: EditedPackage): Promise<ModulePackage> {
  const s = rawSettings(p);
  const fileIds = Array.isArray(s.source_file_ids) ? (s.source_file_ids as number[]) : [];
  return {
    module_id: p.package_id,
    class_id: p.class_id,
    status: p.status,
    source_files: await fileTitles(p.class_id, fileIds),
    settings: {
      title: s.title as string | undefined,
      lesson_date: s.lesson_date as string | undefined,
      due_date: s.due_date as string | undefined,
      due_day: s.due_day as string | undefined,
      tutor_mode: (s.tutor_mode as TutorMode) ?? 'hints_only',
      tutor_reveal_after: (s.tutor_reveal_after as number) ?? 2,
      mastery_threshold: (s.mastery_threshold as number) ?? 0.8,
      learning_goal: (s.learning_goal as string) ?? '',
      course_context: (s.tutor_instructions as string) ?? '',
    },
    generated_by: p.generated_by,
    activities: p.activities,
    questions: p.questions as ModuleQuestion[],
    assignment_id: p.assignment_id,
    review: p.review,
  };
}

/**
 * Path 1, "Create it myself": a brand-new blank module -- no AI call, no source material yet.
 * POST /games/modules/draft-empty {class_id, title?} -> the created package_id (exposed here as
 * module_id), plus one empty flashcards/matching/fill_in activity shell each and zero questions.
 * No approval yet (status 'draft'): an empty module can't be published, so the teacher sends it
 * for approval with submitModule() once moduleProblems() is empty.
 */
export const createEmptyModuleDraft = (classId: number, title?: string) =>
  agentsFetch<{
    status: string; package_id: number; activity_ids: number[]; summary: UnitPackageSummary; missing?: string[];
  }>('/games/modules/draft-empty', {
    method: 'POST',
    body: JSON.stringify({ class_id: classId, ...(title ? { title } : {}) }),
  }).then((r): ModuleCreated => ({ ...r, module_id: r.package_id }));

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
 * Path 2, "Help me create it": the existing 3-step AI flow (agent.py's unit_sources ->
 * draft_package -> review_package graph), reached through the existing POST /unit-package, which
 * now accepts `library_file_ids` as well as (or instead of) a whole `unit`.
 */
export const createAssistedModuleDraft = (body: AssistedModuleRequest) =>
  createUnitPackage({
    class_id: body.class_id,
    library_file_ids: body.file_ids,
    learning_goal: body.learning_goal,
    tutor_instructions: body.course_context,
    lesson_date: body.lesson_date,
    due_date: body.due_date,
    due_day: body.due_day,
    title: body.title,
    tutor_mode: body.tutor_mode,
    tutor_reveal_after: body.tutor_reveal_after,
    mastery_threshold: body.mastery_threshold,
    mc_count: body.mc_count,
    explain_count: body.explain_count,
    card_count: body.card_count,
    offline: body.offline,
  } as UnitPackageRequest).then((r): ModuleCreated => ({ ...r, module_id: r.package_id }));

/** GET /games/unit-package/{id}, adapted to ModulePackage (module_id := package_id, source_files
 * resolved from settings.source_file_ids via the Library). */
export const getModule = (moduleId: number, signal?: AbortSignal): Promise<ModulePackage> =>
  agentsFetch<EditedPackage>(`/games/unit-package/${moduleId}`, { signal }).then(toModulePackage);

export interface ModuleEdit {
  /** Which Library files this draft is built from (saved under settings.source_file_ids). */
  file_ids?: number[];
  questions?: ModuleQuestion[];
  activities?: Array<{ activity_id: number; items: Array<Partial<GameItem>> }>;
  settings?: Partial<ModuleSettings>;
}

export interface ModuleEditResult {
  module: ModulePackage;
  warnings: PackageWarning[];
}

/** PATCH /games/unit-package/{id} (editing.py), translating this folder's `file_ids` /
 * `course_context` vocabulary into the backend's `settings.source_file_ids` /
 * `settings.tutor_instructions`. */
export const updateModule = (moduleId: number, edit: ModuleEdit): Promise<ModuleEditResult> => {
  const settings: Record<string, unknown> = {};
  if (edit.settings) {
    const { course_context, ...rest } = edit.settings;
    Object.assign(settings, rest);
    if (course_context !== undefined) settings.tutor_instructions = course_context;
  }
  if (edit.file_ids !== undefined) settings.source_file_ids = edit.file_ids;
  const body: PackageEdit = {
    ...(edit.questions !== undefined ? { questions: edit.questions as EditableQuestion[] } : {}),
    ...(edit.activities !== undefined ? { activities: edit.activities } : {}),
    ...(Object.keys(settings).length ? { settings: settings as PackageEdit['settings'] } : {}),
  };
  return updateUnitPackage(moduleId, body).then(async (r) => ({ module: await toModulePackage(r.package), warnings: r.warnings }));
};

export interface ModuleRegenerateResult extends ModuleEditResult {
  replaced: RegenerateTarget;
  generated_by: string;
  note: string | null;
}

/** POST /games/unit-package/{id}/regenerate -- replace one question or game card. */
export const regenerateModulePart = (moduleId: number, target: RegenerateTarget): Promise<ModuleRegenerateResult> =>
  regeneratePackagePart(moduleId, target).then(async (r) => ({
    module: await toModulePackage(r.package), warnings: r.warnings, replaced: r.replaced,
    generated_by: r.generated_by, note: r.note,
  }));

/**
 * Publishing goes through the existing approvals flow: the pending publish_unit_package approval
 * created alongside the draft is what actually creates the assignment, questions, games, and
 * calendar event when approved.
 */
export const findModuleApproval = (classId: number, moduleId: number) => findPackageApproval(classId, moduleId);

export const decideModule = (
  classId: number,
  moduleId: number,
  type: 'approve' | 'reject',
  message?: string,
) => decideUnitPackage(classId, moduleId, type, message);

export const moduleDecisionOutput = decisionOutput;

// ---------------------------------------------------------------------------------------------
// Adapters: let the Modules workspace reuse the existing games/check-in editor (PackagePreview /
// PackageEditor, components/checkin/*) instead of rebuilding card/question editing UI. A "module"
// is a unit package under the hood, so these are now plain pass-throughs to the same endpoints
// PackagePreview already hits by default -- kept as named exports so ModulesWorkspace.tsx's call
// sites don't need to change.

export const loadModuleAsPackage = (moduleId: number, signal?: AbortSignal): Promise<EditedPackage> =>
  agentsFetch<EditedPackage>(`/games/unit-package/${moduleId}`, { signal });

export const saveModuleAsPackage = updateUnitPackage;

export const regenerateModuleAsPackage = regeneratePackagePart;

// ---------------------------------------------------------------------------------------------
// Submitting a draft for approval (no empty modules).

/**
 * What still stops a draft from being published -- the same three rules as the backend's
 * package.publish_problems(), so the Submit button can be disabled with the reasons shown.
 * The server re-checks on submit and on publish.
 */
export function moduleProblems(m: {
  settings: { lesson_date?: string | null; due_date?: string | null };
  questions: unknown[];
  activities: Array<{ items: unknown[] }>;
}): string[] {
  const missing: string[] = [];
  const gameItems = m.activities.reduce((n, a) => n + (a.items?.length ?? 0), 0);
  if (m.questions.length === 0 && gameItems === 0) missing.push('Add at least one check-in question or game item.');
  if (!(m.settings.lesson_date ?? '').trim()) missing.push('Set the lesson date.');
  if (!(m.settings.due_date ?? '').trim()) missing.push('Set the due date.');
  return missing;
}

/**
 * POST /games/unit-package/{id}/submit: files the module's one publish_unit_package approval
 * (args {class_id, package_id}). 409 when it isn't a draft or is already waiting; 422
 * {detail: {message, missing: [...]}} when something is missing.
 */
export const submitModule = (moduleId: number) =>
  agentsFetch<UnitPackageCreated>(`/games/unit-package/${moduleId}/submit`, { method: 'POST' });

// ---------------------------------------------------------------------------------------------
// The Modules list: check-ins (published packages), drafts, and practice-only games.

/** The class's check-ins (Express assignments with mode 'checkin'), shaped for CheckinRowList. */
export async function listModuleCheckins(classId: number): Promise<Assignment[]> {
  const rows = (await fetchClassAssignments(classId)) as unknown as Array<Record<string, unknown>>;
  return rows
    .filter((r) => r.mode === 'checkin')
    .map((r): Assignment => ({
      id: String(r.assignment_id),
      title: String(r.assignment_name ?? ''),
      type: typeof r.type === 'string' ? r.type : 'Homework',
      dueDate: '',
      dueDateRaw: (r.due_date as string | null | undefined) ?? null,
      mode: 'checkin',
      unit: (r.unit as string | null | undefined) ?? null,
      lessonDate: (r.lesson_date as string | null | undefined) ?? null,
    }));
}

/** A standalone practice game (study_activities with no package): GET /games/activities. */
export interface PracticeActivity {
  activity_id: number;
  class_id: number;
  unit: string | null;
  kind: string;
  title: string;
  status: 'draft' | 'published' | 'rejected' | string;
  attempts: number;
  created_at: string;
  items: Array<Record<string, string>>;
  review: Array<{ item?: number; ok: boolean; feedback?: string; basis?: string }>;
}

export const listPracticeActivities = (classId: number) =>
  agentsFetch<{ activities: PracticeActivity[] }>(`/games/activities?class_id=${classId}`).then((r) => r.activities);

/** Pending publish approvals, by the package / activity they would publish. */
export async function pendingModuleApprovals(classId: number): Promise<{
  packages: Map<number, Approval>;
  activities: Map<number, Approval>;
}> {
  const { approvals } = await listApprovals(classId, 'pending');
  const packages = new Map<number, Approval>();
  const activities = new Map<number, Approval>();
  for (const a of approvals) {
    if (a.action_name === 'publish_unit_package') packages.set(Number(a.action_args.package_id), a);
    else if (a.action_name === 'publish_activity') activities.set(Number(a.action_args.activity_id), a);
  }
  return { packages, activities };
}

// ---------------------------------------------------------------------------------------------
// Deep links: another screen (e.g. Teaching Improvements' review queue) remembers which module
// or practice game to open, then navigates to the 'AGENT_MODULES' view. Modules reads (and
// clears) it when it mounts. Same pattern as rememberBriefingCheckin in ../checkin/format.ts.

export type ModuleSelection = { packageId: number } | { activityId: number };

const selectionKey = (classId: number) => `lyrning_modules_open_${classId}`;

export function rememberModuleSelection(classId: number, selection: ModuleSelection): void {
  try { window.sessionStorage.setItem(selectionKey(classId), JSON.stringify(selection)); } catch { /* storage unavailable */ }
}

export function takeRememberedModuleSelection(classId: number): ModuleSelection | null {
  try {
    const raw = window.sessionStorage.getItem(selectionKey(classId));
    window.sessionStorage.removeItem(selectionKey(classId));
    if (!raw) return null;
    const v = JSON.parse(raw) as Record<string, unknown>;
    if (Number(v.packageId) > 0) return { packageId: Number(v.packageId) };
    if (Number(v.activityId) > 0) return { activityId: Number(v.activityId) };
    return null;
  } catch {
    return null;
  }
}

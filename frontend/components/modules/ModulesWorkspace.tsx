import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, ArrowLeft, CheckCircle2, ExternalLink, FolderOpen, Gamepad2, Inbox,
  Loader2, MessageCircleQuestion, Pencil, Send, Sparkles, XCircle,
} from 'lucide-react';
import type { AgentPanelProps } from '../agents/registry';
import type { Assignment } from '../../types';
import PackagePreview from '../checkin/PackagePreview';
import { eveningBefore, formatDay, formatDue, isoDay } from '../checkin/format';
import { getUnitPackageForAssignment } from '../../services/agentsApi';
import {
  createAssistedModuleDraft,
  createEmptyModuleDraft,
  decideModule,
  findModuleApproval,
  getModule,
  loadModuleAsPackage,
  moduleDecisionOutput,
  moduleProblems,
  regenerateModuleAsPackage,
  saveModuleAsPackage,
  submitModule,
  takeRememberedModuleSelection,
  TUTOR_MODE_LABEL,
  updateModule,
  type ModulePackage,
  type TutorMode,
} from './api';
import { ModuleList, PendingModuleReview, PracticeActivityDetail } from './ModuleList';
import FilePicker from './FilePicker';
import TutorSettings, { type TutorSettingsValue } from './TutorSettings';

type Section = 'materials' | 'content' | 'tutor' | 'publish';

const SECTIONS: Array<{ key: Section; label: string; icon: typeof FolderOpen }> = [
  { key: 'materials', label: 'Source materials', icon: FolderOpen },
  { key: 'content', label: 'Games & check-in', icon: Gamepad2 },
  { key: 'tutor', label: 'Tutor settings', icon: MessageCircleQuestion },
  { key: 'publish', label: 'Review & submit', icon: Send },
];

const pill = 'inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-medium disabled:opacity-50';
const tabBtn = (active: boolean) =>
  `flex items-center gap-1.5 px-3 py-2 text-sm rounded-lg whitespace-nowrap ${active ? 'bg-black text-white' : 'text-gray-700 hover:bg-gray-100'}`;

const tutorValueFromModule = (m: ModulePackage): TutorSettingsValue => ({
  tutorMode: m.settings.tutor_mode ?? 'hints_only',
  revealAfter: m.settings.tutor_reveal_after ?? 2,
  learningGoal: m.settings.learning_goal ?? '',
  courseContext: m.settings.course_context ?? '',
});

/**
 * The "Modules" workspace. The default screen lists every module in the class (ModuleList):
 * drafts (waiting for approval, or not submitted yet), check-in modules with class progress, and
 * practice-only games. Selecting one opens it here:
 *   - a draft whose publish_unit_package approval is pending -> the approve-in-place review
 *     (UnitCheckinReview: edit, then Approve / Reject);
 *   - any other module -> the four-tab workspace below (source materials, games & check-in,
 *     tutor, review & submit), read-only once published;
 *   - a practice-only game -> its items, review notes, practice signals and Approve / Reject.
 * Two entry points create a new draft ("Create it myself" / "Help me create it").
 *
 * Deep link from another view: rememberModuleSelection(classId, { packageId } | { activityId })
 * (./api.ts), then navigate to 'AGENT_MODULES'; this opens that module when it mounts.
 */
type Screen =
  | { kind: 'list' }
  | { kind: 'create'; entry: 'choice' | 'assisted_form' }
  | { kind: 'opening' }
  | { kind: 'module'; id: number }
  | { kind: 'review'; id: number }
  | { kind: 'activity'; id: number };

const ModulesWorkspace: React.FC<AgentPanelProps> = (props) => <ModulesSession key={props.classId} {...props} />;

const ModulesSession: React.FC<AgentPanelProps> = ({ classId, teacherToken, onOpenApprovals, onOpenCheckin, onOpenBriefing }) => {
  const [screen, setScreen] = useState<Screen>({ kind: 'list' });
  const toList = useCallback(() => setScreen({ kind: 'list' }), []);

  /** A package opens in the approve-in-place review while its approval is pending, else in the workspace. */
  const openPackage = useCallback(async (id: number) => {
    setScreen({ kind: 'opening' });
    const approval = await findModuleApproval(classId, id).catch(() => null);
    setScreen(approval ? { kind: 'review', id } : { kind: 'module', id });
  }, [classId]);

  const openCheckinRow = useCallback(async (a: Assignment) => {
    setScreen({ kind: 'opening' });
    try {
      const p = await getUnitPackageForAssignment(Number(a.id));
      setScreen({ kind: 'module', id: p.package_id });
    } catch {
      // A check-in that wasn't built from a module: its own page is the detail.
      setScreen({ kind: 'list' });
      onOpenCheckin?.(Number(a.id));
    }
  }, [onOpenCheckin]);

  useEffect(() => {
    const sel = takeRememberedModuleSelection(classId);
    if (!sel) return;
    if ('packageId' in sel) void openPackage(sel.packageId);
    else setScreen({ kind: 'activity', id: sel.activityId });
  }, [classId, openPackage]);

  const backButton = (
    <button type="button" onClick={toList} className="inline-flex items-center gap-1 text-sm text-gray-600 hover:text-black">
      <ArrowLeft className="w-4 h-4" aria-hidden="true" /> Back to modules
    </button>
  );
  const frame = 'max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-4';

  switch (screen.kind) {
    case 'opening':
      return (
        <p className={`${frame} text-sm text-gray-500 flex items-center gap-2`}>
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Opening the module…
        </p>
      );
    case 'module':
      return (
        <Workspace
          key={screen.id}
          classId={classId}
          moduleId={screen.id}
          onOpenApprovals={onOpenApprovals}
          onOpenCheckin={onOpenCheckin}
          onBack={toList}
          onSubmitted={() => setScreen({ kind: 'review', id: screen.id })}
        />
      );
    case 'review':
      return (
        <div className={frame}>
          {backButton}
          <PendingModuleReview key={screen.id} classId={classId} packageId={screen.id} onDone={toList}
            onOpenApprovals={onOpenApprovals} onOpenCheckin={onOpenCheckin} />
        </div>
      );
    case 'activity':
      return (
        <div className={frame}>
          {backButton}
          <PracticeActivityDetail key={screen.id} classId={classId} activityId={screen.id}
            teacherToken={teacherToken} onOpenApprovals={onOpenApprovals} />
        </div>
      );
    case 'create':
      return (
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
          {backButton}
          <div>
            <h1 className="text-xl font-semibold text-gray-900">New module</h1>
            <p className="text-sm text-gray-600 mt-1 max-w-2xl">
              Build one lesson's module here: source materials, practice games, check-in questions and
              the tutor, all together, reviewed and published from one screen.
            </p>
          </div>
          {screen.entry === 'choice'
            ? (
              <EntryChoice classId={classId} onCreated={(id) => setScreen({ kind: 'module', id })}
                onPickAssisted={() => setScreen({ kind: 'create', entry: 'assisted_form' })} />
            ) : (
              <AssistedForm
                classId={classId}
                onCancel={() => setScreen({ kind: 'create', entry: 'choice' })}
                onCreated={(id) => setScreen({ kind: 'module', id })}
              />
            )}
        </div>
      );
    default:
      return (
        <ModuleList
          classId={classId}
          onNew={() => setScreen({ kind: 'create', entry: 'choice' })}
          onOpenPackage={(id) => { void openPackage(id); }}
          onOpenActivity={(id) => setScreen({ kind: 'activity', id })}
          onOpenCheckinRow={(a) => { void openCheckinRow(a); }}
          onOpenCheckin={onOpenCheckin}
          onOpenBriefing={onOpenBriefing}
          onOpenApprovals={onOpenApprovals}
        />
      );
  }
};

// ---------------------------------------------------------------------------------------------
// Entry points

const EntryChoice: React.FC<{
  classId: number;
  onCreated: (moduleId: number) => void;
  onPickAssisted: () => void;
}> = ({ classId, onCreated, onPickAssisted }) => {
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');

  const startBlank = async () => {
    setCreating(true);
    setError('');
    try {
      const res = await createEmptyModuleDraft(classId);
      onCreated(res.module_id);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <div className="bg-white rounded-2xl border border-gray-200 p-5 flex flex-col gap-3">
        <Pencil className="w-6 h-6 text-gray-700" aria-hidden="true" />
        <h2 className="font-semibold text-gray-900">Create it myself</h2>
        <p className="text-sm text-gray-600 flex-1">
          Start from a blank module. Pick the exact Library files it's built on, write the games and
          check-in questions yourself, set the tutor, then publish.
        </p>
        <button type="button" onClick={startBlank} disabled={creating}
          className={`${pill} bg-gray-900 text-white hover:bg-gray-800 self-start`}>
          {creating ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Pencil className="w-4 h-4" aria-hidden="true" />}
          {creating ? 'Starting…' : 'Start a blank module'}
        </button>
      </div>
      <div className="bg-white rounded-2xl border border-gray-200 p-5 flex flex-col gap-3">
        <Sparkles className="w-6 h-6 text-[#ba3638]" aria-hidden="true" />
        <h2 className="font-semibold text-gray-900">Help me create it</h2>
        <p className="text-sm text-gray-600 flex-1">
          Pick specific Library files (or a whole unit) and say what students should learn; the games
          agent drafts the games and check-in questions for you to review before publishing.
        </p>
        <button type="button" onClick={onPickAssisted}
          className={`${pill} border border-[#ba3638] text-[#ba3638] hover:bg-[#ba3638]/5 self-start`}>
          <Sparkles className="w-4 h-4" aria-hidden="true" /> Draft it with AI
        </button>
      </div>
      {error && <p role="alert" className="sm:col-span-2 text-sm text-red-700 rounded-lg bg-red-50 border border-red-200 p-3">{error}</p>}
    </div>
  );
};

const field = 'mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gray-400';

/**
 * "Help me create it": today's 3-step AI flow (components/checkin/UnitCheckinEditor.tsx), step 1
 * extended with a specific-files picker (instead of only a unit) and a free-text learning goal.
 * Tutor mode/reveal-after/mastery-threshold are left at sane defaults here and set afterwards in
 * the workspace's own Tutor settings tab, so there's one place that owns those fields.
 */
const AssistedForm: React.FC<{ classId: number; onCancel: () => void; onCreated: (moduleId: number) => void }> = ({ classId, onCancel, onCreated }) => {
  const [fileIds, setFileIds] = useState<number[]>([]);
  const [learningGoal, setLearningGoal] = useState('');
  const [title, setTitle] = useState('');
  const [lessonDate, setLessonDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 2);
    return isoDay(d);
  });
  const [dueDate, setDueDate] = useState(() => eveningBefore(isoDay(new Date())));
  const [dueTouched, setDueTouched] = useState(false);
  const [mcCount, setMcCount] = useState(4);
  const [explainCount, setExplainCount] = useState(2);
  const [useAi, setUseAi] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!dueTouched && lessonDate) setDueDate(eveningBefore(lessonDate));
  }, [lessonDate, dueTouched]);

  const dueIso = useMemo(() => {
    if (!dueDate) return '';
    const d = new Date(dueDate);
    return Number.isNaN(d.getTime()) ? '' : d.toISOString();
  }, [dueDate]);

  const problems = [
    fileIds.length === 0 && 'Pick at least one source file.',
    !learningGoal.trim() && 'State a learning goal.',
    !lessonDate && 'Pick the lesson date.',
  ].filter(Boolean) as string[];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (problems.length || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await createAssistedModuleDraft({
        class_id: classId,
        file_ids: fileIds,
        learning_goal: learningGoal.trim(),
        lesson_date: lessonDate,
        ...(dueIso ? { due_date: dueIso, due_day: dueDate.slice(0, 10) } : {}),
        ...(title.trim() ? { title: title.trim() } : {}),
        tutor_mode: 'hints_only',
        tutor_reveal_after: 2,
        mastery_threshold: 0.8,
        mc_count: mcCount,
        explain_count: explainCount,
        offline: !useAi,
      });
      onCreated(res.module_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-5">
      <button type="button" onClick={onCancel} className="inline-flex items-center gap-1 text-sm text-gray-600 hover:text-black">
        <ArrowLeft className="w-4 h-4" aria-hidden="true" /> Back
      </button>

      <section className="bg-white rounded-2xl border border-gray-200 p-5 space-y-3">
        <h3 className="font-semibold text-gray-900">Source materials</h3>
        <p className="text-sm text-gray-600">Pick the specific files this module is built from.</p>
        <FilePicker classId={classId} selected={fileIds} onChange={setFileIds} />
      </section>

      <section className="bg-white rounded-2xl border border-gray-200 p-5 space-y-3">
        <label className="block text-sm font-medium text-gray-700">Learning goal
          <span className="block text-xs font-normal text-gray-500 mt-0.5">What should students be able to do after this module? This steers what the agent drafts.</span>
          <textarea rows={2} className={field} value={learningGoal} maxLength={2000}
            placeholder="e.g. Identify the reactants and products of photosynthesis and explain why light is required."
            onChange={(e) => setLearningGoal(e.target.value)} />
        </label>
      </section>

      <section className="bg-white rounded-2xl border border-gray-200 p-5 space-y-4">
        <h3 className="font-semibold text-gray-900">Lesson &amp; draft settings</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block text-sm font-medium text-gray-700">Lesson day
            <input type="date" className={field} value={lessonDate} onChange={(e) => setLessonDate(e.target.value)} />
          </label>
          <label className="block text-sm font-medium text-gray-700">Due
            <input type="datetime-local" className={field} value={dueDate}
              onChange={(e) => { setDueTouched(true); setDueDate(e.target.value); }} />
          </label>
        </div>
        <label className="block text-sm font-medium text-gray-700">Title students see
          <input type="text" className={field} value={title} maxLength={120} placeholder="Module title"
            onChange={(e) => setTitle(e.target.value)} />
        </label>
        <div className="grid grid-cols-2 gap-4">
          <label className="block text-sm font-medium text-gray-700">Multiple choice
            <input type="number" min={0} max={10} className={field} value={mcCount}
              onChange={(e) => setMcCount(Math.min(10, Math.max(0, Math.round(Number(e.target.value) || 0))))} />
          </label>
          <label className="block text-sm font-medium text-gray-700">"Explain why"
            <input type="number" min={0} max={5} className={field} value={explainCount}
              onChange={(e) => setExplainCount(Math.min(5, Math.max(0, Math.round(Number(e.target.value) || 0))))} />
          </label>
        </div>
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} />
          Use AI to draft the games and questions (otherwise a simpler no-AI draft is built straight from the files' text)
        </label>
      </section>

      {problems.length > 0 && <ul className="text-sm text-amber-800 list-disc pl-5">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      {error && <p role="alert" className="text-sm text-red-700 rounded-lg bg-red-50 border border-red-200 p-3">{error}</p>}

      <div className="flex gap-2">
        <button type="submit" disabled={submitting || problems.length > 0}
          className={`${pill} bg-[#ba3638] text-white hover:opacity-90`}>
          {submitting ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Sparkles className="w-4 h-4" aria-hidden="true" />}
          {submitting ? (useAi ? 'Drafting and reviewing… (up to a minute)' : 'Drafting…') : 'Draft the module'}
        </button>
        <button type="button" onClick={onCancel} disabled={submitting} className={`${pill} border border-gray-300 text-gray-700 hover:bg-gray-50`}>
          Cancel
        </button>
      </div>
    </form>
  );
};

// ---------------------------------------------------------------------------------------------
// The workspace itself: one draft module, four tabs, shared regardless of how it was created.

const Workspace: React.FC<{
  classId: number;
  moduleId: number;
  onOpenApprovals?: () => void;
  onOpenCheckin?: (assignmentId: number) => void;
  /** Back to the Modules list. */
  onBack: () => void;
  /** After Submit filed the publish approval: the parent opens the approve-in-place review. */
  onSubmitted: () => void;
}> = ({ classId, moduleId, onOpenApprovals, onOpenCheckin, onBack, onSubmitted }) => {
  const [section, setSection] = useState<Section>('materials');
  const [module, setModuleState] = useState<ModulePackage | null>(null);
  const [loadError, setLoadError] = useState('');

  const refresh = useCallback(async () => {
    try {
      const m = await getModule(moduleId);
      setModuleState(m);
      setLoadError('');
      return m;
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
      return null;
    }
  }, [moduleId]);

  useEffect(() => { void refresh(); }, [refresh]);

  // File picker (Source materials tab)
  const [pendingFiles, setPendingFiles] = useState<number[] | null>(null);
  const [savingFiles, setSavingFiles] = useState(false);
  const [filesError, setFilesError] = useState('');
  useEffect(() => { if (module) setPendingFiles(module.source_files.map((f) => f.file_id)); }, [module?.module_id]); // eslint-disable-line react-hooks/exhaustive-deps
  const savedFileIds = useMemo(() => (module ? module.source_files.map((f) => f.file_id).sort() : []), [module]);
  const filesDirty = pendingFiles != null && JSON.stringify([...pendingFiles].sort()) !== JSON.stringify(savedFileIds);

  const saveFiles = async () => {
    if (pendingFiles == null) return;
    setSavingFiles(true);
    setFilesError('');
    try {
      await updateModule(moduleId, { file_ids: pendingFiles });
      await refresh();
    } catch (e) {
      setFilesError(e instanceof Error ? e.message : String(e));
    } finally {
      setSavingFiles(false);
    }
  };

  // Games & check-in editor (reused component)
  const [contentDirty, setContentDirty] = useState(false);

  // Tutor settings tab
  const [tutor, setTutor] = useState<TutorSettingsValue | null>(null);
  useEffect(() => { if (module) setTutor(tutorValueFromModule(module)); }, [module?.module_id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [savingTutor, setSavingTutor] = useState(false);
  const [tutorError, setTutorError] = useState('');
  const tutorDirty = !!module && !!tutor && JSON.stringify(tutor) !== JSON.stringify(tutorValueFromModule(module));

  const saveTutor = async () => {
    if (!tutor) return;
    setSavingTutor(true);
    setTutorError('');
    try {
      await updateModule(moduleId, {
        settings: {
          tutor_mode: tutor.tutorMode,
          tutor_reveal_after: tutor.revealAfter,
          learning_goal: tutor.learningGoal,
          course_context: tutor.courseContext,
        },
      });
      await refresh();
    } catch (e) {
      setTutorError(e instanceof Error ? e.message : String(e));
    } finally {
      setSavingTutor(false);
    }
  };

  // Review & publish tab
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null);
  const [publishError, setPublishError] = useState('');
  const [phase, setPhase] = useState<'review' | 'approved' | 'rejected'>('review');
  const [confirmReject, setConfirmReject] = useState(false);
  const [reason, setReason] = useState('');
  const [output, setOutput] = useState('');

  useEffect(() => { if (section === 'publish') void refresh(); }, [section, refresh]);

  // Is the publish_unit_package approval already filed? null = don't know (approvals unreachable).
  const [pending, setPending] = useState<boolean | null>(null);
  const [submitting, setSubmitting] = useState(false);
  useEffect(() => {
    if (module?.status !== 'draft') return;
    findModuleApproval(classId, moduleId).then((a) => setPending(!!a)).catch(() => setPending(null));
  }, [classId, moduleId, module]);

  const missing = module ? moduleProblems(module) : [];

  const submit = async () => {
    if (submitting) return;
    setSubmitting(true);
    setPublishError('');
    try {
      await submitModule(moduleId);
      onSubmitted();
    } catch (e) {
      setPublishError(e instanceof Error ? e.message : String(e));
      await refresh();
    } finally {
      setSubmitting(false);
    }
  };

  const approve = async () => {
    setBusy('approve');
    setPublishError('');
    try {
      const res = await decideModule(classId, moduleId, 'approve');
      setOutput(moduleDecisionOutput(res));
      setPhase('approved');
    } catch (e) {
      setPublishError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const reject = async () => {
    setBusy('reject');
    setPublishError('');
    try {
      await decideModule(classId, moduleId, 'reject', reason.trim() || undefined);
      setPhase('rejected');
    } catch (e) {
      setPublishError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const anyUnsaved = filesDirty || contentDirty || tutorDirty;

  if (loadError && !module) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-3">
        <p role="alert" className="text-sm text-red-700 rounded-lg bg-red-50 border border-red-200 p-3">Couldn't load this module: {loadError}</p>
        <button type="button" onClick={onBack} className={`${pill} border border-gray-300 text-gray-700 hover:bg-gray-50`}>Back to modules</button>
      </div>
    );
  }
  if (!module) {
    return <p className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 text-sm text-gray-500 inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Loading the module…</p>;
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-4">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1 text-sm text-gray-600 hover:text-black">
        <ArrowLeft className="w-4 h-4" aria-hidden="true" /> Back to modules
      </button>
      <div className="bg-white rounded-xl border border-gray-200 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold text-gray-900">
              {typeof module.settings.title === 'string' && module.settings.title ? module.settings.title : 'Untitled module'}
            </h1>
            <p className="text-sm text-gray-600 mt-1">
              Source materials, practice games, check-in questions and the tutor for one lesson, all in one place.
            </p>
          </div>
          <span className={`text-xs px-2 py-1 rounded-md border ${
            module.status === 'published' ? 'bg-green-50 text-green-800 border-green-200'
              : module.status === 'rejected' ? 'bg-gray-50 text-gray-600 border-gray-200'
                : 'bg-amber-50 text-amber-800 border-amber-200'}`}>
            {module.status}
          </span>
        </div>
        <nav className="flex flex-wrap gap-1.5 mt-4 border-t border-gray-100 pt-3" aria-label="Module sections">
          {SECTIONS.map(({ key, label, icon: Icon }) => (
            <button key={key} type="button" onClick={() => setSection(key)} className={tabBtn(section === key)}>
              <Icon className="w-4 h-4" aria-hidden="true" /> {label}
              {key === 'materials' && filesDirty && <span className="w-1.5 h-1.5 rounded-full bg-amber-500" aria-label="unsaved" />}
              {key === 'content' && contentDirty && <span className="w-1.5 h-1.5 rounded-full bg-amber-500" aria-label="unsaved" />}
              {key === 'tutor' && tutorDirty && <span className="w-1.5 h-1.5 rounded-full bg-amber-500" aria-label="unsaved" />}
            </button>
          ))}
        </nav>
      </div>

      {/* Source materials -- stays mounted (hidden, not unmounted) so switching tabs never loses picks. */}
      <section hidden={section !== 'materials'} className="bg-white rounded-xl border border-gray-200 p-5 space-y-4">
        <div>
          <h2 className="font-semibold text-gray-900">Source materials</h2>
          <p className="text-sm text-gray-600 mt-1">
            Pick the specific Library files this module draws on. Students never see this list; the games
            agent and tutor use it as grounding.
          </p>
        </div>
        {module.status !== 'draft' ? (
          <ul className="text-sm text-gray-800 list-disc pl-5">
            {module.source_files.map((f) => <li key={f.file_id}>{f.title}</li>)}
          </ul>
        ) : (
          <>
            <FilePicker classId={classId} selected={pendingFiles ?? []} onChange={setPendingFiles} />
            {filesError && <p role="alert" className="text-sm text-red-700">{filesError}</p>}
            <div className="flex items-center gap-2">
              <button type="button" onClick={saveFiles} disabled={!filesDirty || savingFiles}
                className={`${pill} bg-gray-900 text-white hover:bg-gray-800`}>
                {savingFiles ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : null}
                {savingFiles ? 'Saving…' : 'Save source materials'}
              </button>
              {!filesDirty && <span className="text-xs text-gray-500">Up to date.</span>}
            </div>
          </>
        )}
      </section>

      {/* Practice games & check-in questions -- the reused games/check-in editor. */}
      <section hidden={section !== 'content'} className="bg-white rounded-xl border border-gray-200 p-4 sm:p-5">
        <h2 className="font-semibold text-gray-900">Practice games &amp; check-in questions</h2>
        <p className="text-sm text-gray-600 mt-1">
          Same editor the "Help me create it" flow already uses for review: write or fix every card and
          question here. Title, lesson day and due date also live in this section.
        </p>
        <PackagePreview
          packageId={moduleId}
          editable={module.status === 'draft'}
          startEditing
          onDirtyChange={setContentDirty}
          loadPackage={loadModuleAsPackage}
          save={saveModuleAsPackage}
          regenerate={regenerateModuleAsPackage}
          hideTutorAndThreshold
          onPackageChange={() => { void refresh(); }}
        />
      </section>

      {/* Tutor settings. */}
      <section hidden={section !== 'tutor'} className="bg-white rounded-xl border border-gray-200 p-5 space-y-4">
        <div>
          <h2 className="font-semibold text-gray-900">Tutor settings</h2>
          <p className="text-sm text-gray-600 mt-1">
            How the tutor helps a student who's stuck on a check-in question, plus what it should know
            about this module.
          </p>
        </div>
        {tutor && (
          <TutorSettings value={tutor} onChange={setTutor} disabled={module.status !== 'draft'} />
        )}
        {tutorError && <p role="alert" className="text-sm text-red-700">{tutorError}</p>}
        {module.status === 'draft' && (
          <div className="flex items-center gap-2">
            <button type="button" onClick={saveTutor} disabled={!tutorDirty || savingTutor}
              className={`${pill} bg-gray-900 text-white hover:bg-gray-800`}>
              {savingTutor ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : null}
              {savingTutor ? 'Saving…' : 'Save tutor settings'}
            </button>
            {!tutorDirty && <span className="text-xs text-gray-500">Up to date.</span>}
          </div>
        )}
      </section>

      {/* Review & submit (then approve or reject once the approval is filed). */}
      <section hidden={section !== 'publish'} className="space-y-4">
        {phase === 'approved' || module.status === 'published' ? (
          <div className="bg-white rounded-2xl border border-gray-200 p-6 space-y-4" role="status">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-7 h-7 text-emerald-600 shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <h2 className="text-xl font-bold text-gray-900">Published to students</h2>
                <p className="text-sm text-gray-600 mt-1">The module is live: students can start on the games and the check-in.</p>
                {output && <p className="text-sm text-gray-700 mt-2 break-words">{output}</p>}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {onOpenCheckin && module.assignment_id != null && (
                <button type="button" onClick={() => onOpenCheckin(module.assignment_id as number)} className={`${pill} bg-gray-900 text-white hover:bg-gray-800`}>
                  <ExternalLink className="w-4 h-4" aria-hidden="true" /> Open the check-in page
                </button>
              )}
              <button type="button" onClick={onBack} className={`${pill} border border-gray-300 text-gray-700 hover:bg-gray-50`}>
                Back to modules
              </button>
            </div>
          </div>
        ) : phase === 'rejected' || module.status === 'rejected' ? (
          <div className="bg-white rounded-2xl border border-gray-200 p-6 space-y-4" role="status">
            <div className="flex items-start gap-3">
              <XCircle className="w-7 h-7 text-gray-500 shrink-0" aria-hidden="true" />
              <div>
                <h2 className="text-xl font-bold text-gray-900">Module rejected</h2>
                <p className="text-sm text-gray-600 mt-1">Nothing was published.</p>
              </div>
            </div>
            <button type="button" onClick={onBack} className={`${pill} bg-gray-900 text-white hover:bg-gray-800`}>
              Back to modules
            </button>
          </div>
        ) : (
          <>
            <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-3">
              <h2 className="font-semibold text-gray-900">What publishing will create</h2>
              <p className="text-sm text-gray-600">
                This is a summary of the draft as last saved in each tab above. Submitting sends it for approval,
                through the same approvals flow as every other assistant action; approving creates the check-in
                assignment, its questions, the games, the tutor's configuration and (when the date allows it) a
                calendar entry.
              </p>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
                <div className="flex gap-2"><dt className="w-32 shrink-0 text-gray-500">Source files</dt>
                  <dd className="text-gray-900">{module.source_files.length === 0 ? 'None picked yet' : module.source_files.map((f) => f.title).join(', ')}</dd></div>
                <div className="flex gap-2"><dt className="w-32 shrink-0 text-gray-500">Title</dt>
                  <dd className="text-gray-900">{module.settings.title || '(untitled)'}</dd></div>
                <div className="flex gap-2"><dt className="w-32 shrink-0 text-gray-500">Lesson</dt>
                  <dd className="text-gray-900">{module.settings.lesson_date ? formatDay(module.settings.lesson_date, true) : '(not set)'}</dd></div>
                <div className="flex gap-2"><dt className="w-32 shrink-0 text-gray-500">Due</dt>
                  <dd className="text-gray-900">{module.settings.due_date ? formatDue(module.settings.due_date) : '(not set)'}</dd></div>
                <div className="flex gap-2"><dt className="w-32 shrink-0 text-gray-500">Games</dt>
                  <dd className="text-gray-900">{module.activities.map((a) => `${a.items.length} ${a.kind}`).join(', ') || 'None'}</dd></div>
                <div className="flex gap-2"><dt className="w-32 shrink-0 text-gray-500">Check-in questions</dt>
                  <dd className="text-gray-900">{module.questions.length}</dd></div>
                <div className="flex gap-2"><dt className="w-32 shrink-0 text-gray-500">Tutor</dt>
                  <dd className="text-gray-900">
                    {TUTOR_MODE_LABEL[(module.settings.tutor_mode ?? 'hints_only') as TutorMode]}
                    {module.settings.tutor_mode === 'answer_after_tries' ? ` (after ${module.settings.tutor_reveal_after ?? 2} tries)` : ''}
                  </dd></div>
                <div className="flex gap-2 sm:col-span-2"><dt className="w-32 shrink-0 text-gray-500">Learning goal</dt>
                  <dd className="text-gray-900 break-words">{module.settings.learning_goal || '(not set)'}</dd></div>
              </dl>
              {anyUnsaved && (
                <p className="flex items-start gap-1.5 text-xs text-amber-800 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2">
                  <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                  There are unsaved changes in another tab. Save them first, or they won't be part of what's published.
                </p>
              )}
              {missing.length > 0 && (
                <div className="flex items-start gap-1.5 text-xs text-amber-800 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2" role="status">
                  <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="font-medium">Before this can be {pending ? 'published' : 'submitted'}:</p>
                    <ul className="list-disc pl-4 mt-1">{missing.map((m) => <li key={m}>{m}</li>)}</ul>
                    <p className="mt-1">Lesson day, due date, questions and game cards are in "Games &amp; check-in".</p>
                  </div>
                </div>
              )}
            </div>

            <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-3">
              {publishError && <p role="alert" className="text-sm text-red-700 rounded-lg bg-red-50 border border-red-200 p-3">{publishError}</p>}
              {confirmReject ? (
                <div className="space-y-3">
                  <p className="text-sm text-gray-800">Reject this draft? Nothing is published and the draft is closed.</p>
                  <label className="block text-sm font-medium text-gray-700">Why? (optional)
                    <input type="text" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)}
                      className={field} />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={reject} disabled={busy !== null} className={`${pill} bg-red-600 text-white hover:bg-red-700`}>
                      {busy === 'reject' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <XCircle className="w-4 h-4" aria-hidden="true" />}
                      Reject the draft
                    </button>
                    <button type="button" onClick={() => setConfirmReject(false)} disabled={busy !== null} className={`${pill} border border-gray-300 text-gray-700 hover:bg-gray-50`}>
                      Keep it
                    </button>
                  </div>
                </div>
              ) : !pending ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={submit} disabled={submitting || missing.length > 0 || anyUnsaved}
                      className={`${pill} bg-[#ba3638] text-white hover:opacity-90`}>
                      {submitting ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Send className="w-4 h-4" aria-hidden="true" />}
                      {submitting ? 'Submitting…' : 'Submit for approval'}
                    </button>
                  </div>
                  <p className="text-xs text-gray-500">
                    {missing.length > 0 ? 'Submit unlocks once everything above is filled in.'
                      : anyUnsaved ? 'Save the other tabs first.'
                        : 'Nothing is published yet: submitting puts it in your approvals, then you approve or reject it here.'}
                  </p>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={approve} disabled={busy !== null || missing.length > 0}
                    className={`${pill} bg-emerald-600 text-white hover:bg-emerald-700`}>
                    {busy === 'approve' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Send className="w-4 h-4" aria-hidden="true" />}
                    {busy === 'approve' ? 'Publishing…' : 'Approve and publish'}
                  </button>
                  {onOpenApprovals && (
                    <button type="button" onClick={onOpenApprovals} disabled={busy !== null} className={`${pill} border border-gray-300 text-gray-700 hover:bg-gray-50`}>
                      <Inbox className="w-4 h-4" aria-hidden="true" /> Review later in Approvals
                    </button>
                  )}
                  <button type="button" onClick={() => setConfirmReject(true)} disabled={busy !== null} className={`${pill} border border-red-300 text-red-700 hover:bg-red-50`}>
                    <XCircle className="w-4 h-4" aria-hidden="true" /> Reject
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
};

export default ModulesWorkspace;

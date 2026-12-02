import React, { useCallback, useEffect, useState } from 'react';
import { Gamepad2, Hourglass, Inbox, Loader2, Pencil, Plus, Send, XCircle } from 'lucide-react';
import type { Assignment } from '../../types';
import CheckinRowList from '../CheckinRowList';
import UnitCheckinReview, { type ReviewStep } from '../checkin/UnitCheckinReview';
import { formatDay, GAME_LABEL } from '../checkin/format';
import {
  decideApproval,
  getUnitPackage,
  type Approval,
  type UnitPackage,
  type UnitPackageCreated,
} from '../../services/agentsApi';
import { getCheckinOverview, type CheckinDraft } from '../../services/classOverviewApi';
import { fetchTeacherGameInsights, type TeacherGameItemInsight } from '../../services/api';
import {
  listModuleCheckins,
  listPracticeActivities,
  pendingModuleApprovals,
  type PracticeActivity,
} from './api';

const pill = 'inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-medium disabled:opacity-50';
const chip = 'text-xs font-medium rounded-full border px-2 py-0.5 whitespace-nowrap';
const rowBtn = 'w-full text-left bg-white border rounded-2xl px-4 sm:px-5 py-4 shadow-sm hover:shadow-md transition-all flex flex-col gap-2 sm:flex-row sm:items-center focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ba3638]';
const errorBox = 'text-sm text-red-700 rounded-lg bg-red-50 border border-red-200 p-3';

const ACTIVITY_STATUS: Record<string, { label: string; cls: string }> = {
  published: { label: 'Published', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  rejected: { label: 'Rejected', cls: 'bg-gray-100 text-gray-600 border-gray-200' },
  draft: { label: 'Draft', cls: 'bg-gray-50 text-gray-700 border-gray-200' },
};
const WAITING = { label: 'Waiting for approval', cls: 'bg-amber-50 text-amber-800 border-amber-200' };

const Loading: React.FC<{ text: string }> = ({ text }) => (
  <p className="text-sm text-gray-500 inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> {text}</p>
);

// ---------------------------------------------------------------------------------------------
// The list: drafts, check-in modules, practice-only games.

export const ModuleList: React.FC<{
  classId: number;
  onNew: () => void;
  onOpenPackage: (packageId: number) => void;
  onOpenActivity: (activityId: number) => void;
  onOpenCheckinRow: (a: Assignment) => void;
  onOpenCheckin?: (assignmentId: number) => void;
  onOpenBriefing?: (assignmentId: number) => void;
  onOpenApprovals?: () => void;
}> = ({ classId, onNew, onOpenPackage, onOpenActivity, onOpenCheckinRow, onOpenCheckin, onOpenBriefing, onOpenApprovals }) => {
  const [checkins, setCheckins] = useState<Assignment[] | null>(null);
  const [drafts, setDrafts] = useState<CheckinDraft[] | null>(null);
  const [activities, setActivities] = useState<PracticeActivity[] | null>(null);
  const [pending, setPending] = useState<{ packages: Set<number>; activities: Set<number> }>(
    { packages: new Set(), activities: new Set() });
  const [errors, setErrors] = useState<string[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    const live = () => !controller.signal.aborted;
    const fail = (label: string) => (e: unknown) => {
      if (live()) setErrors((prev) => [...prev, `${label}: ${e instanceof Error ? e.message : String(e)}`]);
    };
    setErrors([]);
    listModuleCheckins(classId)
      .then((c) => { if (live()) setCheckins(c); })
      .catch((e) => { if (live()) setCheckins([]); fail("Couldn't load check-ins")(e); });
    getCheckinOverview(classId, controller.signal)
      .then((o) => { if (live()) setDrafts(o.drafts); })
      .catch((e) => { if (live()) setDrafts([]); fail("Couldn't load drafts")(e); });
    listPracticeActivities(classId)
      .then((a) => { if (live()) setActivities(a); })
      .catch((e) => { if (live()) setActivities([]); fail("Couldn't load practice games")(e); });
    pendingModuleApprovals(classId)
      .then((p) => { if (live()) setPending({ packages: new Set(p.packages.keys()), activities: new Set(p.activities.keys()) }); })
      .catch(() => { /* rows just won't say "waiting" */ });
    return () => controller.abort();
  }, [classId]);

  const actionBtn = 'px-2.5 py-1.5 rounded-lg text-xs font-medium text-gray-600 border border-gray-200 hover:bg-gray-50 shrink-0';
  const renderActions = (a: Assignment) => (
    <>
      {onOpenBriefing && (
        <button type="button" onClick={() => onOpenBriefing(Number(a.id))} className={actionBtn} title="Open the before-class briefing">
          Briefing
        </button>
      )}
      {onOpenCheckin && (
        <button type="button" onClick={() => onOpenCheckin(Number(a.id))} className={actionBtn} title="Open the check-in's page">
          Check-in page
        </button>
      )}
    </>
  );

  const loading = checkins == null || drafts == null || activities == null;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">Modules</h1>
          <p className="text-sm text-gray-600 mt-1 max-w-2xl">
            Every module in this class: drafts waiting for you, check-ins students are working on, and
            practice-only games. Open one to edit it, approve it or see how it's going.
          </p>
        </div>
        <button type="button" onClick={onNew} className={`${pill} bg-[#ba3638] text-white hover:opacity-90`}>
          <Plus className="w-4 h-4" aria-hidden="true" /> New module
        </button>
      </div>

      {errors.map((e) => <p key={e} role="alert" className={errorBox}>{e}</p>)}
      {loading && <Loading text="Loading modules…" />}

      {drafts != null && drafts.length > 0 && (
        <section className="space-y-2" aria-labelledby="modules-drafts">
          <h2 id="modules-drafts" className="font-semibold text-gray-900">Drafts</h2>
          {drafts.map((d) => {
            const waiting = pending.packages.has(d.package_id);
            return (
              <button key={d.package_id} type="button" onClick={() => onOpenPackage(d.package_id)}
                className={`${rowBtn} border-dashed ${waiting ? 'border-amber-300' : 'border-gray-300'}`}>
                <span className="flex items-start gap-3 flex-1 min-w-0">
                  <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${waiting ? 'bg-amber-50 text-amber-700' : 'bg-gray-100 text-gray-600'}`}>
                    {waiting ? <Hourglass className="w-4 h-4" aria-hidden="true" /> : <Pencil className="w-4 h-4" aria-hidden="true" />}
                  </span>
                  <span className="block min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-semibold text-black break-words">{d.title}</span>
                      {waiting
                        ? <span className={`${chip} ${WAITING.cls}`}>{WAITING.label}</span>
                        : <span className={`${chip} ${ACTIVITY_STATUS.draft.cls}`}>Not submitted yet</span>}
                    </span>
                    <span className="flex flex-wrap gap-1.5 mt-1">
                      {d.unit && <span className="text-xs rounded-full bg-gray-100 text-gray-700 px-2 py-0.5 break-words">{d.unit}</span>}
                      {d.lesson_date && (
                        <span className="text-xs rounded-full bg-[#ba3638]/10 text-[#ba3638] px-2 py-0.5">Lesson {formatDay(d.lesson_date)}</span>
                      )}
                    </span>
                  </span>
                </span>
                <span className="self-end sm:self-auto text-sm font-medium text-[#ba3638] whitespace-nowrap">
                  {waiting ? 'Review →' : 'Keep editing →'}
                </span>
              </button>
            );
          })}
        </section>
      )}

      {checkins != null && (
        <section className="space-y-2" aria-labelledby="modules-checkins">
          <h2 id="modules-checkins" className="font-semibold text-gray-900">Check-in modules</h2>
          {checkins.length === 0
            ? <p className="text-sm text-gray-500 italic">No published check-ins yet.</p>
            : (
              <CheckinRowList
                classId={classId}
                checkins={checkins}
                hideDrafts
                onOpen={onOpenCheckinRow}
                onOpenApprovals={onOpenApprovals ?? (() => undefined)}
                renderActions={renderActions}
              />
            )}
        </section>
      )}

      {activities != null && (
        <section className="space-y-2" aria-labelledby="modules-practice">
          <h2 id="modules-practice" className="font-semibold text-gray-900">Practice-only games</h2>
          {activities.length === 0
            ? <p className="text-sm text-gray-500 italic">No practice-only games.</p>
            : activities.map((a) => {
              const st = pending.activities.has(a.activity_id) ? WAITING : ACTIVITY_STATUS[a.status] ?? ACTIVITY_STATUS.draft;
              return (
                <button key={a.activity_id} type="button" onClick={() => onOpenActivity(a.activity_id)} className={`${rowBtn} border-gray-100`}>
                  <span className="flex items-start gap-3 flex-1 min-w-0">
                    <span className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 bg-gray-100 text-gray-700">
                      <Gamepad2 className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <span className="block min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="font-semibold text-black break-words">{a.title}</span>
                        <span className={`${chip} ${st.cls}`}>{st.label}</span>
                      </span>
                      <span className="text-xs text-gray-500 mt-1 block">
                        {GAME_LABEL[a.kind] ?? a.kind} · {a.items.length} item{a.items.length === 1 ? '' : 's'}
                      </span>
                    </span>
                  </span>
                  <span className="self-end sm:self-auto text-sm font-medium text-[#ba3638] whitespace-nowrap">Open →</span>
                </button>
              );
            })}
        </section>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------------------------
// A draft whose publish approval is pending: the approve-in-place review (edit, then publish).

export const PendingModuleReview: React.FC<{
  classId: number;
  packageId: number;
  onDone: () => void;
  onOpenApprovals?: () => void;
  onOpenCheckin?: (assignmentId: number) => void;
}> = ({ classId, packageId, onDone, onOpenApprovals, onOpenCheckin }) => {
  const [pkg, setPkg] = useState<UnitPackage | null>(null);
  const [error, setError] = useState('');
  const [step, setStep] = useState<ReviewStep>(2);

  useEffect(() => {
    const controller = new AbortController();
    getUnitPackage(packageId, controller.signal).then(setPkg)
      .catch((e) => { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : String(e)); });
    return () => controller.abort();
  }, [packageId]);

  if (error) return <p role="alert" className={errorBox}>Couldn't load this module: {error}</p>;
  if (!pkg) return <Loading text="Loading the draft…" />;

  const count = (kind: string) => pkg.activities.find((a) => a.kind === kind)?.items.length ?? 0;
  const created: UnitPackageCreated = {
    status: 'waiting_for_approval',
    thread_id: '',
    approval_groups: [],
    package_id: packageId,
    summary: {
      flashcards: count('flashcards'),
      matching: count('matching'),
      fill_in: count('fill_in'),
      mc: pkg.questions.filter((q) => q.kind === 'choice').length,
      explain: pkg.questions.filter((q) => q.kind === 'explain').length,
      generated_by: pkg.generated_by ?? 'manual',
    },
  };
  const title = typeof pkg.settings.title === 'string' ? pkg.settings.title : '';
  return (
    <UnitCheckinReview
      classId={classId}
      unit={pkg.unit || title || 'module'}
      created={created}
      step={step}
      onStepChange={setStep}
      onDone={onDone}
      onOpenApprovals={onOpenApprovals ?? onDone}
      onViewCheckin={onOpenCheckin}
      onDraftAgain={onDone}
    />
  );
};

// ---------------------------------------------------------------------------------------------
// A practice-only game: items, review notes, practice signals, and Approve / Reject when pending.

export const PracticeActivityDetail: React.FC<{
  classId: number;
  activityId: number;
  teacherToken?: string;
  onOpenApprovals?: () => void;
}> = ({ classId, activityId, teacherToken, onOpenApprovals }) => {
  const [activity, setActivity] = useState<PracticeActivity | null>(null);
  const [approval, setApproval] = useState<Approval | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null);
  const [insights, setInsights] = useState<TeacherGameItemInsight[] | null>(null);
  const [insightError, setInsightError] = useState('');

  const load = useCallback(async () => {
    try {
      const [acts, pend] = await Promise.all([
        listPracticeActivities(classId),
        pendingModuleApprovals(classId).catch(() => null),
      ]);
      const a = acts.find((x) => x.activity_id === activityId) ?? null;
      if (!a) setError('This practice game no longer exists.');
      setActivity(a);
      setApproval(pend?.activities.get(activityId) ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [classId, activityId]);
  useEffect(() => { void load(); }, [load]);

  const published = activity?.status === 'published';
  useEffect(() => {
    if (!published || !teacherToken) return;
    fetchTeacherGameInsights(classId, activityId, teacherToken).then(setInsights)
      .catch((e) => setInsightError(e instanceof Error ? e.message : 'Could not load practice signals.'));
  }, [published, classId, activityId, teacherToken]);

  const decide = async (type: 'approve' | 'reject') => {
    if (!approval || busy) return;
    setBusy(type);
    setError('');
    try {
      await decideApproval(approval.approval_id, { type });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  if (!activity) return error ? <p role="alert" className={errorBox}>{error}</p> : <Loading text="Loading the game…" />;
  const st = approval ? WAITING : ACTIVITY_STATUS[activity.status] ?? ACTIVITY_STATUS.draft;
  const canApprove = !!approval && approval.allowed_decisions.includes('approve');

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-gray-200 p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold text-gray-900 break-words">{activity.title}</h1>
            <p className="text-sm text-gray-600 mt-1">
              Practice-only {GAME_LABEL[activity.kind] ?? activity.kind} · {activity.items.length} item{activity.items.length === 1 ? '' : 's'}
            </p>
          </div>
          <span className={`${chip} ${st.cls}`}>{st.label}</span>
        </div>
        <ul className="text-sm text-gray-800 list-disc pl-5 space-y-1">
          {activity.items.map((it, i) => (
            <li key={i} className="break-words">{it.front ?? it.term ?? it.sentence} → {it.back ?? it.definition ?? it.answer}</li>
          ))}
        </ul>
        {activity.review.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer font-medium text-gray-700">Review notes</summary>
            <ul className="mt-2 space-y-1 pl-5">
              {activity.review.map((v, i) => (
                <li key={i} className={v.ok ? 'text-green-700' : 'text-red-700'}>
                  Item {(v.item ?? i) + 1}: {v.ok ? (v.basis ?? 'passed review') : (v.feedback || 'needs revision')}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>

      {approval && (
        <div className="bg-white rounded-xl border border-gray-200 p-5 space-y-3">
          {approval.description && <p className="text-sm text-gray-700">{approval.description}</p>}
          {error && <p role="alert" className={errorBox}>{error}</p>}
          <div className="flex flex-wrap gap-2">
            {canApprove && (
              <button type="button" onClick={() => decide('approve')} disabled={busy !== null}
                className={`${pill} bg-emerald-600 text-white hover:bg-emerald-700`}>
                {busy === 'approve' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Send className="w-4 h-4" aria-hidden="true" />}
                {busy === 'approve' ? 'Publishing…' : 'Approve and publish'}
              </button>
            )}
            {!canApprove && onOpenApprovals && (
              <button type="button" onClick={onOpenApprovals} className={`${pill} border border-gray-300 text-gray-700 hover:bg-gray-50`}>
                <Inbox className="w-4 h-4" aria-hidden="true" /> Fix the items in Approvals
              </button>
            )}
            <button type="button" onClick={() => decide('reject')} disabled={busy !== null}
              className={`${pill} border border-red-300 text-red-700 hover:bg-red-50`}>
              {busy === 'reject' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <XCircle className="w-4 h-4" aria-hidden="true" />}
              Reject
            </button>
          </div>
          {!canApprove && (
            <p className="text-xs text-gray-500">Some items failed review, so this game can't be approved as it is. Fix them in Approvals, or reject it.</p>
          )}
        </div>
      )}

      {published && (
        <div className="bg-white rounded-xl border border-gray-200 p-5 space-y-2" aria-label="Aggregated practice signals">
          <h2 className="font-semibold text-gray-900">Practice signals</h2>
          {!teacherToken && <p className="text-xs text-amber-700">Sign in again to view student practice signals.</p>}
          {insightError && <p role="alert" className="text-sm text-red-700">{insightError}</p>}
          {teacherToken && !insights && !insightError && <Loading text="Loading practice signals…" />}
          {insights?.map((item) => (
            <div key={item.itemIndex} className="rounded-lg bg-gray-50 p-3 text-sm">
              <p className="font-medium text-gray-800">{item.prompt}</p>
              <p className="mt-1 text-gray-600">
                {item.responses} response(s) · {item.knowIt} {activity.kind === 'flashcards' ? 'know it' : 'correct'} · {item.practiceAgain} practice again
              </p>
            </div>
          ))}
          {insights && insights.every((item) => item.responses === 0) && <p className="text-xs text-gray-500">No student ratings yet.</p>}
        </div>
      )}
    </div>
  );
};

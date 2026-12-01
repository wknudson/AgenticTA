import React, { useEffect, useMemo, useState } from 'react';
import LessonDayPicker from './LessonDayPicker';
import { AlertTriangle, ArrowLeft, Check, ChevronDown, FolderOpen, Loader2, Sparkles, Wand2 } from 'lucide-react';
import {
  createUnitPackage,
  getAgentsHealth,
  listCheckins,
  listLibraryUnits,
  type CheckinSummary,
  type LibraryUnit,
  type TutorMode,
  type UnitPackageCreated,
} from '../../services/agentsApi';
import { getCheckinSuggestions, type CheckinSuggestion } from '../../services/schedulerFeedApi';
import { eveningBefore, formatDay, formatDue, isoDay } from './format';
import UnitCheckinReview, { type ReviewStep } from './UnitCheckinReview';

interface Props {
  classId: number;
  /** "← Check-ins". */
  onCancel: () => void;
  onOpenApprovals: () => void;
  /** Preselect this unit (e.g. "Make a check-in" from a Library unit). Ignored if it has no filed files. */
  initialUnit?: string;
  /** Start on this lesson day (YYYY-MM-DD), e.g. from a day on the Calendar. The due follows it. */
  initialLessonDate?: string;
  /** After approving in place: open the published check-in. Without it, the success screen says where to find it. */
  onViewCheckin?: (assignmentId: number) => void;
}

type Step = 1 | ReviewStep;

const STEPS: Array<{ n: Step; label: string }> = [
  { n: 1, label: 'Unit & lesson day' },
  { n: 2, label: 'Review & edit' },
  { n: 3, label: 'Publish' },
];

const field = 'mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gray-400';
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(n) ? Math.round(n) : lo));

/** The three steps across the top; finished steps get a check. */
const Stepper: React.FC<{ step: Step; published: boolean }> = ({ step, published }) => (
  <ol className="flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm" aria-label="Steps">
    {STEPS.map((s, i) => {
      const done = published || s.n < step;
      const current = !published && s.n === step;
      return (
        <li key={s.n} className="flex items-center gap-1.5 sm:gap-2 min-w-0" aria-current={current ? 'step' : undefined}>
          {i > 0 && <span className="w-3 sm:w-8 h-px bg-gray-300 shrink-0" aria-hidden="true" />}
          <span
            className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-semibold shrink-0 ${
              done ? 'bg-emerald-600 text-white' : current ? 'bg-[#ba3638] text-white' : 'bg-gray-200 text-gray-600'
            }`}
          >
            {done ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : s.n}
          </span>
          <span className={`min-w-0 leading-tight ${current ? 'font-semibold text-gray-900' : 'text-gray-600'}`}>
            <span className="sr-only">Step {s.n}: </span>{s.label}
            {done && <span className="sr-only"> (done)</span>}
          </span>
        </li>
      );
    })}
  </ol>
);

/**
 * "New check-in", in three steps:
 *   1. Unit & lesson day: a Library unit, the lesson it prepares for (the Calendar's suggestions are
 *      one-click chips), the due date and title; tutor and question settings under "More options".
 *      "Draft it" asks the games agent for the practice games + check-in questions.
 *   2. Review & edit the draft (UnitCheckinReview / PackagePreview in edit mode).
 *   3. Publish: approve in place (the same approval the Approvals tab shows), then open the check-in.
 * Nothing reaches students until the teacher approves it.
 */
const UnitCheckinEditor: React.FC<Props> = ({ classId, onCancel, onOpenApprovals, initialUnit, initialLessonDate, onViewCheckin }) => {
  const [units, setUnits] = useState<LibraryUnit[] | null>(null);
  const [unitsError, setUnitsError] = useState('');
  const [aiReady, setAiReady] = useState<boolean | null>(null);
  const [checkins, setCheckins] = useState<CheckinSummary[]>([]);
  const [suggestions, setSuggestions] = useState<CheckinSuggestion[] | null>(null);

  const [unit, setUnit] = useState(initialUnit ?? '');
  const [lessonDate, setLessonDate] = useState(() => {
    if (initialLessonDate && /^\d{4}-\d{2}-\d{2}$/.test(initialLessonDate)) return initialLessonDate;
    const d = new Date();
    d.setDate(d.getDate() + 2);
    return isoDay(d);
  });
  const [dueDate, setDueDate] = useState('');
  const [dueTouched, setDueTouched] = useState(false);
  const [title, setTitle] = useState('');
  const [titleTouched, setTitleTouched] = useState(false);
  const [tutorMode, setTutorMode] = useState<TutorMode>('hints_only');
  const [revealAfter, setRevealAfter] = useState(2);
  const [threshold, setThreshold] = useState(80);
  const [mcCount, setMcCount] = useState(4);
  const [explainCount, setExplainCount] = useState(2);
  const [useAi, setUseAi] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState<UnitPackageCreated | null>(null);
  const [step, setStep] = useState<Step>(1);
  const [published, setPublished] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setUnits(null);
    setUnitsError('');
    setSuggestions(null);
    listLibraryUnits(classId, controller.signal)
      .then((r) => {
        if (controller.signal.aborted) return;
        const filed = r.units.filter((u) => u.unit);
        setUnits(filed);
        // Keep the preselected unit only if the Library has it; else the first unit.
        setUnit((current) => (filed.some((u) => u.unit === current) ? current : filed[0]?.unit || ''));
      })
      .catch((e) => { if (!controller.signal.aborted) setUnitsError(e instanceof Error ? e.message : String(e)); });
    listCheckins(classId, controller.signal)
      .then((r) => { if (!controller.signal.aborted) setCheckins(r.checkins); })
      .catch(() => { /* the duplicate warning is a nice-to-have */ });
    getCheckinSuggestions(classId, controller.signal)
      .then((r) => { if (!controller.signal.aborted) setSuggestions(r.suggestions); })
      .catch(() => { if (!controller.signal.aborted) setSuggestions([]); /* suggestions are a shortcut, not required */ });
    getAgentsHealth()
      .then((h) => {
        if (controller.signal.aborted) return;
        const games = h.agents.find((a) => a.name === 'games');
        const ready = !!games?.ready;
        setAiReady(ready);
        setUseAi(ready);
      })
      .catch(() => { if (!controller.signal.aborted) setAiReady(false); });
    return () => controller.abort();
  }, [classId]);

  // A preselected unit that arrives (or changes) after the units loaded.
  useEffect(() => {
    if (initialUnit && units?.some((u) => u.unit === initialUnit)) setUnit(initialUnit);
  }, [initialUnit, units]);

  // The due date follows the lesson date (evening before) until the teacher changes it.
  useEffect(() => {
    if (!dueTouched && lessonDate) setDueDate(eveningBefore(lessonDate));
  }, [lessonDate, dueTouched]);

  useEffect(() => {
    if (!titleTouched) setTitle(unit ? `${unit} practice + check-in` : '');
  }, [unit, titleTouched]);

  const today = isoDay(new Date());
  const total = mcCount + explainCount;
  const dueIso = useMemo(() => {
    if (!dueDate) return '';
    const d = new Date(dueDate);
    return Number.isNaN(d.getTime()) ? '' : d.toISOString();
  }, [dueDate]);
  const problems = [
    !unit && 'Pick a unit.',
    !lessonDate && 'Pick the lesson date.',
    lessonDate && lessonDate < today && 'The lesson date is in the past.',
    dueDate && !dueIso && 'The due date is not a valid date.',
    dueIso && lessonDate && dueDate.slice(0, 10) > lessonDate && 'The due date should be on or before the lesson.',
    total < 1 && 'Ask at least one check-in question.',
  ].filter(Boolean) as string[];

  // Scheduler suggestions for units the Library has, on days still ahead.
  const chips = useMemo(
    () => (suggestions ?? []).filter((s) => s.lesson_date >= today && (units ?? []).some((u) => u.unit === s.unit)).slice(0, 6),
    [suggestions, units, today],
  );

  const applySuggestion = (s: CheckinSuggestion) => {
    setUnit(s.unit);
    setLessonDate(s.lesson_date);
    setTitleTouched(false);
    // The scheduler's due day; the evening before the lesson unless it picked another day.
    const due = s.due_day ? `${s.due_day.slice(0, 10)}T23:59` : '';
    if (due && due !== eveningBefore(s.lesson_date)) {
      setDueTouched(true);
      setDueDate(due);
    } else {
      setDueTouched(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (problems.length || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await createUnitPackage({
        class_id: classId,
        unit,
        lesson_date: lessonDate,
        ...(dueIso ? { due_date: dueIso, due_day: dueDate.slice(0, 10) } : {}),
        ...(title.trim() ? { title: title.trim() } : {}),
        tutor_mode: tutorMode,
        tutor_reveal_after: revealAfter,
        mastery_threshold: threshold / 100,
        mc_count: mcCount,
        explain_count: explainCount,
        offline: !useAi,
      });
      setCreated(res);
      setStep(2);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const header = (
    <div className="space-y-4">
      <div>
        <button type="button" onClick={onCancel} className="inline-flex items-center gap-1 text-sm text-gray-600 hover:text-black">
          <ArrowLeft className="w-4 h-4" aria-hidden="true" /> Check-ins
        </button>
        <h2 className="text-3xl font-bold text-black mt-2">New check-in</h2>
      </div>
      <Stepper step={step} published={published} />
    </div>
  );

  if (created && step !== 1) {
    return (
      <div className="max-w-3xl space-y-6 animate-fadeIn">
        {header}
        <UnitCheckinReview
          classId={classId}
          unit={unit}
          created={created}
          step={step}
          onStepChange={setStep}
          onPublished={() => setPublished(true)}
          onDone={onCancel}
          onOpenApprovals={onOpenApprovals}
          onViewCheckin={onViewCheckin}
          onDraftAgain={() => { setCreated(null); setError(''); setStep(1); }}
        />
      </div>
    );
  }

  // Not blocking: two check-ins for the same unit and lesson is usually a mistake, but not always.
  const duplicate = checkins.find((c) => c.unit === unit && (c.lesson_date ?? '').slice(0, 10) === lessonDate);
  const moreSummary = [
    tutorMode === 'hints_only' ? 'Hints only' : `Answer after ${revealAfter} tries`,
    `unlocks at ${threshold}%`,
    `${mcCount} multiple choice + ${explainCount} "explain why"`,
    useAi ? 'AI draft' : 'No-AI draft',
  ].join(' · ');

  return (
    <form onSubmit={submit} className="max-w-2xl space-y-6 animate-fadeIn">
      {header}
      <p className="text-sm text-gray-600 -mt-2">
        Students practice with games at home, then answer a short check-in with the tutor. Full credit for working
        through every question; you get a briefing before class.
      </p>

      <section className="bg-white rounded-2xl border border-gray-200 p-5 space-y-4">
        <h3 className="font-semibold text-gray-900">Unit and lesson day</h3>

        {chips.length > 0 && (
          <div>
            <p className="text-sm font-medium text-gray-700">Suggested by the Calendar</p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {chips.map((s) => {
                const on = s.unit === unit && s.lesson_date === lessonDate;
                return (
                  <li key={`${s.unit}|${s.lesson_date}`}>
                    <button
                      type="button"
                      onClick={() => applySuggestion(s)}
                      aria-pressed={on}
                      title={s.reason}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors ${
                        on ? 'border-[#ba3638] bg-[#ba3638]/10 text-[#ba3638]' : 'border-gray-300 text-gray-700 hover:border-gray-500 hover:bg-gray-50'
                      }`}
                    >
                      {on ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />}
                      <span className="font-medium">{s.unit}</span>
                      <span className="text-gray-500">· {formatDay(s.lesson_date)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <p className="mt-1 text-xs text-gray-500">One click fills the unit and lesson day. Hover a chip for the reason.</p>
          </div>
        )}

        <label className="block text-sm font-medium text-gray-700">Unit from the Library
          {units === null && !unitsError ? (
            <p className="mt-1 text-sm text-gray-500 inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Loading units…</p>
          ) : unitsError ? (
            <p className="mt-1 text-sm text-red-700" role="alert">Couldn't load units: {unitsError}</p>
          ) : units && units.length === 0 ? (
            <p className="mt-1 text-sm text-gray-600 rounded-lg bg-gray-50 border border-gray-200 p-3 flex gap-2">
              <FolderOpen className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              No units yet. File your materials under a unit in the Library tab, then come back.
            </p>
          ) : (
            <select className={field} value={unit} onChange={(e) => setUnit(e.target.value)} required>
              {units?.map((u) => (
                <option key={u.unit!} value={u.unit!}>{u.unit} ({u.total} file{u.total === 1 ? '' : 's'})</option>
              ))}
            </select>
          )}
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="block text-sm font-medium text-gray-700">
            <LessonDayPicker classId={classId} value={lessonDate || null} onChange={setLessonDate} label="Lesson day" moveOffDaysOff />
            <span className="mt-1 block text-xs font-normal text-gray-500">
              The class this check-in prepares for. Days off and weekends come from the class calendar.
            </span>
          </div>
          <label className="block text-sm font-medium text-gray-700">Due
            <input type="datetime-local" className={field} value={dueDate}
              onChange={(e) => { setDueTouched(true); setDueDate(e.target.value); }} />
            <span className="mt-1 block text-xs text-gray-500">
              {dueTouched ? (
                <button type="button" className="underline" onClick={() => setDueTouched(false)}>Reset to the evening before</button>
              ) : 'Defaults to the evening before the lesson.'}
            </span>
          </label>
        </div>
        <div aria-live="polite">
          {duplicate && (
            <p className="text-sm text-amber-900 rounded-lg bg-amber-50 border border-amber-200 p-3 flex gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                There's already a check-in for <strong>{unit}</strong> before the {formatDay(lessonDate)} lesson:
                {' '}&ldquo;{duplicate.title}&rdquo;. Drafting another one gives students two check-ins for the same class.
                You can still go ahead.
              </span>
            </p>
          )}
        </div>
        <label className="block text-sm font-medium text-gray-700">Title students see
          <input type="text" className={field} value={title} maxLength={120} placeholder="Unit practice + check-in"
            onChange={(e) => { setTitleTouched(true); setTitle(e.target.value); }} />
        </label>
      </section>

      {/* Tutor, mastery, question counts and the generator: sensible defaults, tucked away. */}
      <section className="bg-white rounded-2xl border border-gray-200">
        <button
          type="button"
          onClick={() => setMoreOpen((o) => !o)}
          aria-expanded={moreOpen}
          aria-controls="checkin-more-options"
          className="w-full flex items-start justify-between gap-3 p-5 text-left rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ba3638]"
        >
          <span className="min-w-0">
            <span className="block font-semibold text-gray-900">More options</span>
            <span className="block text-xs text-gray-500 mt-0.5">{moreSummary}</span>
          </span>
          <ChevronDown className={`w-5 h-5 text-gray-400 shrink-0 transition-transform ${moreOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
        {moreOpen && (
          <div id="checkin-more-options" className="px-5 pb-5 space-y-5 border-t border-gray-100 pt-4">
            <fieldset>
              <legend className="text-sm font-medium text-gray-700">When a student misses a question, the tutor gives…</legend>
              <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className={`rounded-xl border p-3 cursor-pointer ${tutorMode === 'hints_only' ? 'border-gray-900 ring-1 ring-gray-900' : 'border-gray-200 hover:border-gray-400'}`}>
                  <span className="flex items-center gap-2 text-sm font-medium text-gray-900">
                    <input type="radio" name="tutor_mode" aria-label="Hints only" checked={tutorMode === 'hints_only'} onChange={() => setTutorMode('hints_only')} />
                    Hints only
                  </span>
                  <span className="mt-1 block text-xs text-gray-600">Questions and hints, never the answer.</span>
                </label>
                <label className={`rounded-xl border p-3 cursor-pointer ${tutorMode === 'answer_after_tries' ? 'border-gray-900 ring-1 ring-gray-900' : 'border-gray-200 hover:border-gray-400'}`}>
                  <span className="flex items-center gap-2 text-sm font-medium text-gray-900">
                    <input type="radio" name="tutor_mode" aria-label="The answer after honest tries" checked={tutorMode === 'answer_after_tries'} onChange={() => setTutorMode('answer_after_tries')} />
                    The answer after honest tries
                  </span>
                  <span className="mt-1 flex items-center gap-2 text-xs text-gray-600">
                    After
                    <input type="number" min={1} max={5} value={revealAfter} aria-label="Honest tries before the tutor explains"
                      disabled={tutorMode !== 'answer_after_tries'}
                      onChange={(e) => setRevealAfter(clamp(Number(e.target.value), 1, 5))}
                      className="w-14 rounded border border-gray-300 px-2 py-0.5 text-sm disabled:bg-gray-100" />
                    tries, then the student explains it back.
                  </span>
                </label>
              </div>
            </fieldset>
            <label className="block text-sm font-medium text-gray-700">
              Check-in unlocks at <span className="font-semibold text-gray-900">{threshold}%</span> of the practice cards mastered
              <input type="range" min={50} max={100} step={5} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))}
                className="mt-2 block w-full accent-gray-900" />
            </label>
            <div className="grid grid-cols-2 gap-4">
              <label className="block text-sm font-medium text-gray-700">Multiple choice
                <input type="number" min={0} max={10} value={mcCount} className={field}
                  onChange={(e) => setMcCount(clamp(Number(e.target.value), 0, 10))} />
              </label>
              <label className="block text-sm font-medium text-gray-700">"Explain why"
                <input type="number" min={0} max={5} value={explainCount} className={field}
                  onChange={(e) => setExplainCount(clamp(Number(e.target.value), 0, 5))} />
              </label>
            </div>
            <fieldset>
              <legend className="text-sm font-medium text-gray-700">How to draft it</legend>
              <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className={`rounded-xl border p-3 cursor-pointer ${useAi ? 'border-gray-900 ring-1 ring-gray-900' : 'border-gray-200 hover:border-gray-400'}`}>
                  <span className="flex items-center gap-2 text-sm font-medium text-gray-900">
                    <input type="radio" name="generator" aria-label="Use AI" checked={useAi} onChange={() => setUseAi(true)} />
                    <Sparkles className="w-4 h-4" aria-hidden="true" /> Use AI
                  </span>
                  <span className="mt-1 block text-xs text-gray-600">
                    Writes and reviews the cards and questions from the unit's files. Needs an API key
                    {aiReady === false && <span className="text-amber-700"> (none found for the games agent)</span>}.
                  </span>
                </label>
                <label className={`rounded-xl border p-3 cursor-pointer ${!useAi ? 'border-gray-900 ring-1 ring-gray-900' : 'border-gray-200 hover:border-gray-400'}`}>
                  <span className="flex items-center gap-2 text-sm font-medium text-gray-900">
                    <input type="radio" name="generator" aria-label="No-AI draft" checked={!useAi} onChange={() => setUseAi(false)} />
                    <Wand2 className="w-4 h-4" aria-hidden="true" /> No-AI draft
                  </span>
                  <span className="mt-1 block text-xs text-gray-600">Builds a simpler draft straight from the unit's text. Free, works offline; review it closely.</span>
                </label>
              </div>
            </fieldset>
          </div>
        )}
      </section>

      {lessonDate && (
        <p className="text-sm text-gray-700">
          Students finish by <strong>{dueDate ? formatDue(dueIso || dueDate) : 'the evening before'}</strong> for the lesson on{' '}
          <strong>{formatDay(lessonDate)}</strong>: {total} check-in question{total === 1 ? '' : 's'}, unlocked at {threshold}% practice.
        </p>
      )}
      {problems.length > 0 && <ul className="text-sm text-amber-800 list-disc pl-5">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      {error && <p role="alert" className="text-sm text-red-700 rounded-lg bg-red-50 border border-red-200 p-3">{error}</p>}

      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={submitting || problems.length > 0 || !units?.length}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#ba3638] text-white text-sm font-medium hover:opacity-90 disabled:opacity-50">
          {submitting ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Sparkles className="w-4 h-4" aria-hidden="true" />}
          {submitting ? (useAi ? 'Drafting and reviewing… (up to a minute)' : 'Drafting…') : 'Draft it'}
        </button>
        <button type="button" onClick={onCancel} disabled={submitting}
          className="px-5 py-2.5 rounded-full border border-gray-300 text-gray-700 text-sm font-medium hover:bg-gray-50 disabled:opacity-50">
          Cancel
        </button>
      </div>
    </form>
  );
};

export default UnitCheckinEditor;

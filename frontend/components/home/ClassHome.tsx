/**
 * A class's Home page (view HOME, the default when a class opens): the next lesson's check-in,
 * what needs the teacher, and one card per assistant (agent tab) with a live status line.
 * Existing endpoints only:
 *   - GET /agents/scheduler/feed            (schedulerFeedApi)  next check-in, its progress, drafts
 *   - GET /agents/misconceptions/checkins   (classOverviewApi)  check-ins due soon
 *   - GET /agents/approvals                 (countPendingApprovals)
 *   - GET /agents/filing/files              (library/libraryApi) files filed / to review
 * Each call fails on its own: a card whose data didn't load just shows no status.
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle, ArrowRight, CalendarDays, CheckCircle2, ClipboardCheck, FileWarning, FolderOpen, Hourglass,
  Inbox, Lightbulb, Loader2, Plus, type LucideIcon,
} from 'lucide-react';
import type { ViewState } from '../../types';
import { AGENT_TABS } from '../agents/registry';
import { listFiles, type LibraryFile } from '../agents/library/libraryApi';
import { ProgressBar } from '../CheckinRowList';
import { formatDay, formatDue, isoDay } from '../checkin/format';
import { getSchedulerFeed, type FeedCheckin, type SchedulerFeed } from '../../services/schedulerFeedApi';
import { countPendingApprovals, getCheckinOverview, type ClassCheckinOverview } from '../../services/classOverviewApi';

interface ClassHomeProps {
  classId: number;
  className?: string;
  /** Go to a tab. */
  onNavigate: (view: ViewState) => void;
  /** Open a check-in's page. */
  onOpenCheckin: (assignmentId: number) => void;
  /** Open the before-class briefing for a check-in. */
  onOpenBriefing: (assignmentId: number) => void;
  /** Start "New check-in". */
  onNewCheckin: () => void;
}

/** undefined = loading, null = failed. */
type Loaded<T> = T | null | undefined;

const DAY_MS = 24 * 60 * 60 * 1000;
const HORIZON_DAYS = 120;

const card = 'bg-white rounded-2xl border border-gray-200 shadow-sm';
const focusRing = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ba3638] focus-visible:ring-offset-1';
const btn = `inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-medium transition-colors ${focusRing}`;

/** The soonest check-in whose lesson (or, without one, due day) is today or later. */
function nextCheckin(checkins: FeedCheckin[], today: string): FeedCheckin | null {
  const day = (c: FeedCheckin) => (c.lesson_date || c.due_day || (c.due_date ?? '').slice(0, 10) || '').slice(0, 10);
  return checkins
    .filter((c) => day(c) >= today && c.status !== 'closed')
    .sort((a, b) => day(a).localeCompare(day(b)) || a.assignment_id - b.assignment_id)[0] ?? null;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const ClassHome: React.FC<ClassHomeProps> = ({ classId, className, onNavigate, onOpenCheckin, onOpenBriefing, onNewCheckin }) => {
  const [feed, setFeed] = useState<Loaded<SchedulerFeed>>(undefined);
  const [overview, setOverview] = useState<Loaded<ClassCheckinOverview>>(undefined);
  const [pending, setPending] = useState<Loaded<number>>(undefined);
  const [files, setFiles] = useState<Loaded<LibraryFile[]>>(undefined);

  useEffect(() => {
    const controller = new AbortController();
    const live = () => !controller.signal.aborted;
    setFeed(undefined); setOverview(undefined); setPending(undefined); setFiles(undefined);
    const start = isoDay(new Date());
    const end = isoDay(new Date(Date.now() + HORIZON_DAYS * DAY_MS));
    getSchedulerFeed(classId, start, end, controller.signal)
      .then((f) => { if (live()) setFeed(f); })
      .catch(() => { if (live()) setFeed(null); });
    getCheckinOverview(classId, controller.signal)
      .then((o) => { if (live()) setOverview(o); })
      .catch(() => { if (live()) setOverview(null); });
    countPendingApprovals(classId)
      .then((n) => { if (live()) setPending(n); })
      .catch(() => { if (live()) setPending(null); });
    listFiles(classId)
      .then((r) => { if (live()) setFiles(r.files); })
      .catch(() => { if (live()) setFiles(null); });
    return () => controller.abort();
  }, [classId]);

  const today = isoDay(new Date());
  const next = useMemo(() => (feed ? nextCheckin(feed.checkins, today) : null), [feed, today]);
  const nextDraft = useMemo(
    () => (feed?.drafts ?? []).filter((d) => !d.lesson_date || d.lesson_date >= today)
      .sort((a, b) => (a.lesson_date ?? '9').localeCompare(b.lesson_date ?? '9'))[0] ?? null,
    [feed, today],
  );
  const filedCount = files ? files.filter((f) => f.status === 'filed').length : null;
  const reviewCount = files ? files.filter((f) => f.status === 'needs_review').length : null;
  const dueSoon = (overview?.checkins ?? []).filter((c) => c.status === 'due_soon');
  const checkinCount = overview ? overview.checkins.length : null;
  const liveCount = overview ? overview.checkins.filter((c) => c.status !== 'closed').length : null;
  const draftCount = overview ? overview.drafts.length : feed ? feed.drafts.length : null;

  const loading = feed === undefined || overview === undefined || files === undefined;
  // A new class: nothing filed, no check-ins, no drafts (and we actually heard back from the services).
  const isEmpty = !loading && files !== null && files.length === 0
    && (overview === null || (overview.checkins.length === 0 && overview.drafts.length === 0))
    && (feed === null || (feed.checkins.length === 0 && feed.drafts.length === 0));

  // ---- Your assistants: one card per tab, with a live status where we have one ---------------
  const nextDue = next?.due_date ?? null;
  const status: Record<string, string | null> = {
    AGENT_LIBRARY: files ? `${plural(filedCount ?? 0, 'file')} filed · ${reviewCount ?? 0} to review` : null,
    AGENT_SCHEDULER: feed
      ? nextDue ? `Next due ${formatDue(nextDue)}` : feed.events.length ? `${plural(feed.events.length, 'date')} coming up` : 'Nothing dated yet'
      : null,
    CHECKINS: overview
      ? `${liveCount ?? 0} open · ${plural(checkinCount ?? 0, 'check-in')} in all${draftCount ? ` · ${draftCount} draft${draftCount === 1 ? '' : 's'}` : ''}`
      : null,
    AGENT_INSIGHTS: next ? `Briefing for ${next.title}` : overview && overview.checkins.length ? 'Briefings for every check-in' : null,
    AGENT_MATERIALS: null,
    AGENT_APPROVALS: pending == null ? null : pending ? `${pending} waiting` : 'Nothing waiting',
  };
  const tabInfo = (view: string) => AGENT_TABS.find((t) => t.view === view);
  const assistants: Array<{ view: ViewState; label: string; icon: LucideIcon; blurb: string }> = [];
  for (const view of ['AGENT_LIBRARY', 'AGENT_SCHEDULER']) {
    const t = tabInfo(view);
    if (t) assistants.push({ view: t.view, label: t.label, icon: t.icon, blurb: t.blurb });
  }
  assistants.push({
    view: 'CHECKINS', label: 'Check-ins', icon: ClipboardCheck,
    blurb: 'Turns a unit into practice games and a short check-in, with a tutor that helps students along.',
  });
  for (const t of AGENT_TABS) {
    if (t.view !== 'AGENT_LIBRARY' && t.view !== 'AGENT_SCHEDULER') assistants.push({ view: t.view, label: t.label, icon: t.icon, blurb: t.blurb });
  }

  // ---- Needs you ------------------------------------------------------------------------------
  const needs: Array<{ key: string; icon: LucideIcon; text: string; view: ViewState; tone: 'red' | 'amber' }> = [];
  if (pending) needs.push({ key: 'approvals', icon: Inbox, text: `${plural(pending, 'approval')} waiting for your OK`, view: 'AGENT_APPROVALS', tone: 'red' });
  if (reviewCount) needs.push({ key: 'files', icon: FileWarning, text: `${plural(reviewCount, 'Library file')} to review`, view: 'AGENT_LIBRARY', tone: 'amber' });
  for (const c of dueSoon) {
    needs.push({ key: `due-${c.assignment_id}`, icon: Hourglass, text: `${c.title} is due ${formatDue(c.due_date)}`, view: 'CHECKINS', tone: 'amber' });
  }
  const needsUnknown = pending === undefined || files === undefined || overview === undefined;

  return (
    <div className="space-y-8 animate-fadeIn">
      <div>
        <h2 className="text-3xl sm:text-4xl font-bold text-black">Home</h2>
        {className && <p className="text-sm text-gray-600 mt-1">{className}</p>}
      </div>

      {isEmpty && (
        <section className={`${card} p-6 sm:p-8 text-center`}>
          <FolderOpen className="w-10 h-10 mx-auto text-[#ba3638]" aria-hidden="true" />
          <h3 className="mt-3 text-xl font-bold text-gray-900">Start by filing your syllabus in the Library</h3>
          <p className="mt-1 text-sm text-gray-600 max-w-md mx-auto">
            Your assistants work from your files: the Library sorts them by unit, the Calendar picks up the dates,
            and Check-ins builds practice from each unit.
          </p>
          <button type="button" onClick={() => onNavigate('AGENT_LIBRARY')} className={`${btn} mt-4 bg-[#ba3638] text-white hover:opacity-90`}>
            <FolderOpen className="w-4 h-4" aria-hidden="true" /> Open the Library
          </button>
        </section>
      )}

      {!isEmpty && (
        <div className="grid grid-cols-1 lg:grid-cols-[3fr_2fr] gap-6">
          {/* Next lesson */}
          <section className={`${card} p-5 sm:p-6`} aria-labelledby="home-next">
            <h3 id="home-next" className="text-sm font-semibold uppercase tracking-wide text-gray-500">Next lesson</h3>
            {feed === undefined ? (
              <p className="mt-3 text-sm text-gray-500 inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Loading…</p>
            ) : next ? (
              <div className="mt-3 space-y-3">
                <div>
                  <p className="text-xl font-bold text-gray-900 break-words">{next.title}</p>
                  <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm text-gray-600">
                    {next.lesson_date && <span>Lesson <strong className="text-gray-900">{formatDay(next.lesson_date)}</strong></span>}
                    {next.due_date && <span>Due {formatDue(next.due_date)}</span>}
                    {next.unit && <span className="text-xs self-center rounded-full bg-gray-100 text-gray-700 px-2 py-0.5">{next.unit}</span>}
                  </p>
                </div>
                <ProgressBar counts={next.counts} />
                <div className="flex flex-wrap gap-2 pt-1">
                  <button type="button" onClick={() => onOpenCheckin(next.assignment_id)} className={`${btn} bg-gray-900 text-white hover:bg-gray-800`}>
                    Open <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button type="button" onClick={() => onOpenBriefing(next.assignment_id)} className={`${btn} border border-gray-300 text-gray-700 hover:bg-gray-50`}>
                    <Lightbulb className="w-4 h-4" aria-hidden="true" /> Briefing
                  </button>
                  <button type="button" onClick={() => onNavigate('AGENT_SCHEDULER')} className={`${btn} border border-gray-300 text-gray-700 hover:bg-gray-50`}>
                    <CalendarDays className="w-4 h-4" aria-hidden="true" /> Calendar
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-3 space-y-3">
                {feed === null && (
                  <p className="text-sm text-gray-500 flex gap-2"><AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" /> The calendar didn't load, so the next lesson isn't shown.</p>
                )}
                {feed && nextDraft ? (
                  <p className="text-sm text-gray-700">
                    <strong>{nextDraft.title}</strong>
                    {nextDraft.lesson_date && <> for {formatDay(nextDraft.lesson_date)}</>} is drafted and waiting for your approval.
                  </p>
                ) : feed ? (
                  <p className="text-sm text-gray-700">No check-in is planned for an upcoming lesson yet.</p>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  {feed && nextDraft ? (
                    <button type="button" onClick={() => onNavigate('AGENT_APPROVALS')} className={`${btn} bg-gray-900 text-white hover:bg-gray-800`}>
                      <Inbox className="w-4 h-4" aria-hidden="true" /> Review in Approvals
                    </button>
                  ) : (
                    <button type="button" onClick={onNewCheckin} className={`${btn} bg-[#ba3638] text-white hover:opacity-90`}>
                      <Plus className="w-4 h-4" aria-hidden="true" /> New check-in
                    </button>
                  )}
                  <button type="button" onClick={() => onNavigate('AGENT_SCHEDULER')} className={`${btn} border border-gray-300 text-gray-700 hover:bg-gray-50`}>
                    <CalendarDays className="w-4 h-4" aria-hidden="true" /> Calendar
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* Needs you */}
          <section className={`${card} p-5 sm:p-6`} aria-labelledby="home-needs">
            <h3 id="home-needs" className="text-sm font-semibold uppercase tracking-wide text-gray-500">Needs you</h3>
            {needs.length > 0 ? (
              <ul className="mt-3 space-y-2">
                {needs.map((n) => {
                  const Icon = n.icon;
                  return (
                    <li key={n.key}>
                      <button
                        type="button"
                        onClick={() => onNavigate(n.view)}
                        className={`w-full flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left text-sm hover:shadow-sm transition-shadow ${focusRing} ${
                          n.tone === 'red' ? 'border-[#ba3638]/30 bg-[#ba3638]/5' : 'border-amber-200 bg-amber-50'
                        }`}
                      >
                        <Icon className={`w-4 h-4 shrink-0 ${n.tone === 'red' ? 'text-[#ba3638]' : 'text-amber-700'}`} aria-hidden="true" />
                        <span className="flex-1 min-w-0 break-words text-gray-900">{n.text}</span>
                        <ArrowRight className="w-4 h-4 shrink-0 text-gray-400" aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : needsUnknown ? (
              <p className="mt-3 text-sm text-gray-500 inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Checking…</p>
            ) : (
              <p className="mt-3 text-sm text-gray-700 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" aria-hidden="true" /> You're all caught up.
              </p>
            )}
          </section>
        </div>
      )}

      {/* Your assistants */}
      <section aria-labelledby="home-assistants" className="space-y-3">
        <h3 id="home-assistants" className="text-lg font-semibold text-gray-900">Your assistants</h3>
        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {assistants.map((a) => {
            const Icon = a.icon;
            const line = status[a.view];
            return (
              <li key={a.view}>
                <button
                  type="button"
                  onClick={() => onNavigate(a.view)}
                  className={`group w-full h-full ${card} p-4 text-left hover:shadow-md transition-shadow flex gap-3 ${focusRing}`}
                >
                  <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-[#ba3638]/10 text-[#ba3638] group-hover:bg-[#ba3638] group-hover:text-white transition-colors">
                    <Icon className="w-5 h-5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-gray-900 group-hover:text-[#ba3638]">{a.label}</span>
                      <ArrowRight className="w-4 h-4 text-gray-300 group-hover:text-[#ba3638] shrink-0" aria-hidden="true" />
                    </span>
                    <span className="block text-sm text-gray-600 mt-0.5">{a.blurb}</span>
                    {line && <span className="block text-xs font-medium text-gray-800 mt-2">{line}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
};

export default ClassHome;

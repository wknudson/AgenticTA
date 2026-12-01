/**
 * The teacher's new Home page (view HOME), superseding components/home/ClassHome.tsx as part of
 * the nav consolidation into Home | Class | Modules | Teaching Improvements | Library | Calendar
 * (see components/nav/README.md for the full integration contract). Summarizes: the next lesson,
 * what needs the teacher's attention, and one card per workspace.
 *
 * Data sources (existing endpoints, reused as-is from ClassHome.tsx):
 *   - GET /agents/scheduler/feed            (schedulerFeedApi)   next check-in, its progress, drafts
 *   - GET /agents/misconceptions/checkins   (classOverviewApi)   check-ins due soon
 *   - GET /agents/filing/files              (library/libraryApi) files filed / to review
 *   - GET /agents/approvals                 (agentsApi)          pending approvals, bucketed below
 * Each call fails on its own: a card whose data didn't load just shows no status.
 *
 * TODO(integration pass): "what needs review" is meant to be a real per-workspace signal (Modules'
 * module-publish queue, Teaching Improvements' own queue, Calendar's publish queue). Today there's
 * only one generic endpoint (GET /agents/approvals, one row per pending action) with no per-
 * workspace split, so useWorkspaceReviewSignals below buckets by `action_name` as a placeholder.
 * Replace it with real per-workspace endpoints once Modules / Teaching Improvements exist.
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle, ArrowRight, CalendarDays, CheckCircle2, FileWarning, FolderOpen, Hourglass,
  Inbox, LayoutGrid, Loader2, Plus, TrendingUp, Users, type LucideIcon,
} from 'lucide-react';
import type { ViewState } from '../../types';
import { AGENT_TABS } from '../agents/registry';
import { listApprovals } from '../../services/agentsApi';
import { listFiles, type LibraryFile } from '../agents/library/libraryApi';
import { ProgressBar } from '../CheckinRowList';
import { formatDay, formatDue, isoDay } from '../checkin/format';
import { getSchedulerFeed, type FeedCheckin, type SchedulerFeed } from '../../services/schedulerFeedApi';
import { getCheckinOverview, type ClassCheckinOverview } from '../../services/classOverviewApi';

interface TeacherHomeProps {
  classId: number;
  className?: string;
  /** Go to a nav item's view. */
  onNavigate: (view: ViewState) => void;
  /** Open a check-in's page (today lives under Modules). */
  onOpenCheckin: (assignmentId: number) => void;
  /** Open the before-class briefing for a check-in. */
  onOpenBriefing: (assignmentId: number) => void;
  /** Start "New check-in" (today lives under Modules). */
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

interface WorkspaceReviewSignals {
  /** Count bucketed to "module publish review" (today: unit-package publish approvals). */
  modules: number;
  /** Count bucketed to Calendar (today: calendar-publish approvals). */
  calendar: number;
  /** Everything else, shown as Teaching Improvements' own pending badge. */
  teachingImprovements: number;
  total: number;
}

/**
 * PLACEHOLDER data source — see the file-level TODO. Buckets today's single, flat
 * GET /agents/approvals list by `action_name` so Modules / Calendar / Teaching Improvements each
 * get a plausible count to show, without a real per-workspace endpoint existing yet.
 */
function useWorkspaceReviewSignals(classId: number): Loaded<WorkspaceReviewSignals> {
  const [signals, setSignals] = useState<Loaded<WorkspaceReviewSignals>>(undefined);
  useEffect(() => {
    let live = true;
    setSignals(undefined);
    listApprovals(classId, 'pending')
      .then(({ approvals }) => {
        if (!live) return;
        let modules = 0;
        let calendar = 0;
        let teachingImprovements = 0;
        for (const a of approvals) {
          if (a.action_name === 'publish_unit_package') modules += 1;
          else if (a.action_name === 'publish_calendar') calendar += 1;
          else teachingImprovements += 1;
        }
        setSignals({ modules, calendar, teachingImprovements, total: approvals.length });
      })
      .catch(() => { if (live) setSignals(null); });
    return () => { live = false; };
  }, [classId]);
  return signals;
}

const TeacherHome: React.FC<TeacherHomeProps> = ({ classId, className, onNavigate, onOpenCheckin, onOpenBriefing, onNewCheckin }) => {
  const [feed, setFeed] = useState<Loaded<SchedulerFeed>>(undefined);
  const [overview, setOverview] = useState<Loaded<ClassCheckinOverview>>(undefined);
  const [files, setFiles] = useState<Loaded<LibraryFile[]>>(undefined);
  const review = useWorkspaceReviewSignals(classId);

  useEffect(() => {
    const controller = new AbortController();
    const live = () => !controller.signal.aborted;
    setFeed(undefined); setOverview(undefined); setFiles(undefined);
    const start = isoDay(new Date());
    const end = isoDay(new Date(Date.now() + HORIZON_DAYS * DAY_MS));
    getSchedulerFeed(classId, start, end, controller.signal)
      .then((f) => { if (live()) setFeed(f); })
      .catch(() => { if (live()) setFeed(null); });
    getCheckinOverview(classId, controller.signal)
      .then((o) => { if (live()) setOverview(o); })
      .catch(() => { if (live()) setOverview(null); });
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

  const loading = feed === undefined || overview === undefined || files === undefined;
  // A new class: nothing filed, no check-ins, no drafts (and we actually heard back from the services).
  const isEmpty = !loading && files !== null && files.length === 0
    && (overview === null || (overview.checkins.length === 0 && overview.drafts.length === 0))
    && (feed === null || (feed.checkins.length === 0 && feed.drafts.length === 0));

  // ---- Your workspaces: one card per nav item (besides Home), with a live status where we have one ----
  const libraryTab = AGENT_TABS.find((t) => t.view === 'AGENT_LIBRARY');
  const calendarTab = AGENT_TABS.find((t) => t.view === 'AGENT_SCHEDULER');
  const nextDue = next?.due_date ?? null;
  const workspaces: Array<{ view: ViewState; label: string; icon: LucideIcon; blurb: string; status: string | null }> = [
    {
      view: 'AGENT_CLASS', label: 'Class', icon: Users,
      blurb: 'Your roster, grades and class-wide metrics in one place.',
      status: null,
    },
    {
      view: 'AGENT_MODULES', label: 'Modules', icon: LayoutGrid,
      blurb: 'Turns a unit into practice games and a check-in, with your review before it reaches students.',
      status: review === undefined ? null : review === null ? null : review.modules ? `${plural(review.modules, 'module')} waiting for review` : 'Nothing waiting',
    },
    {
      view: 'AGENT_TEACHING_IMPROVEMENTS', label: 'Teaching Improvements', icon: TrendingUp,
      blurb: 'Finds what students got wrong and suggests updates to your materials.',
      status: review === undefined ? null : review === null ? null : review.teachingImprovements ? `${plural(review.teachingImprovements, 'item')} waiting` : 'Nothing waiting',
    },
    {
      view: 'AGENT_LIBRARY', label: libraryTab?.label ?? 'Library', icon: libraryTab?.icon ?? FolderOpen,
      blurb: libraryTab?.blurb ?? 'Files your handouts, notes and tests by unit.',
      status: files ? `${plural(filedCount ?? 0, 'file')} filed · ${reviewCount ?? 0} to review` : null,
    },
    {
      view: 'AGENT_SCHEDULER', label: calendarTab?.label ?? 'Calendar', icon: calendarTab?.icon ?? CalendarDays,
      blurb: calendarTab?.blurb ?? 'Builds the class calendar from your files.',
      status: feed
        ? nextDue ? `Next due ${formatDue(nextDue)}` : feed.events.length ? `${plural(feed.events.length, 'date')} coming up` : 'Nothing dated yet'
        : null,
    },
  ];

  // ---- Needs you ------------------------------------------------------------------------------
  const needs: Array<{ key: string; icon: LucideIcon; text: string; view: ViewState; tone: 'red' | 'amber' }> = [];
  if (review?.modules) needs.push({ key: 'modules', icon: Inbox, text: `${plural(review.modules, 'module')} waiting for your OK`, view: 'AGENT_MODULES', tone: 'red' });
  if (review?.calendar) needs.push({ key: 'calendar-approvals', icon: Inbox, text: `${plural(review.calendar, 'calendar change')} waiting for your OK`, view: 'AGENT_SCHEDULER', tone: 'red' });
  if (review?.teachingImprovements) needs.push({ key: 'teaching-improvements', icon: Inbox, text: `${plural(review.teachingImprovements, 'item')} waiting in Teaching Improvements`, view: 'AGENT_TEACHING_IMPROVEMENTS', tone: 'amber' });
  if (reviewCount) needs.push({ key: 'files', icon: FileWarning, text: `${plural(reviewCount, 'Library file')} to review`, view: 'AGENT_LIBRARY', tone: 'amber' });
  for (const c of dueSoon) {
    needs.push({ key: `due-${c.assignment_id}`, icon: Hourglass, text: `${c.title} is due ${formatDue(c.due_date)}`, view: 'AGENT_MODULES', tone: 'amber' });
  }
  const needsUnknown = review === undefined || files === undefined || overview === undefined;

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
            Your workspaces work from your files: the Library sorts them by unit, the Calendar picks up the dates,
            and Modules builds practice from each unit.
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
                    <TrendingUp className="w-4 h-4" aria-hidden="true" /> Briefing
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
                    <button type="button" onClick={() => onNavigate('AGENT_MODULES')} className={`${btn} bg-gray-900 text-white hover:bg-gray-800`}>
                      <Inbox className="w-4 h-4" aria-hidden="true" /> Review in Modules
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

      {/* Your workspaces */}
      <section aria-labelledby="home-workspaces" className="space-y-3">
        <h3 id="home-workspaces" className="text-lg font-semibold text-gray-900">Your workspaces</h3>
        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {workspaces.map((w) => {
            const Icon = w.icon;
            return (
              <li key={w.view}>
                <button
                  type="button"
                  onClick={() => onNavigate(w.view)}
                  className={`group w-full h-full ${card} p-4 text-left hover:shadow-md transition-shadow flex gap-3 ${focusRing}`}
                >
                  <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-[#ba3638]/10 text-[#ba3638] group-hover:bg-[#ba3638] group-hover:text-white transition-colors">
                    <Icon className="w-5 h-5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-gray-900 group-hover:text-[#ba3638]">{w.label}</span>
                      <ArrowRight className="w-4 h-4 text-gray-300 group-hover:text-[#ba3638] shrink-0" aria-hidden="true" />
                    </span>
                    <span className="block text-sm text-gray-600 mt-0.5">{w.blurb}</span>
                    {w.status && <span className="block text-xs font-medium text-gray-800 mt-2">{w.status}</span>}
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

export default TeacherHome;

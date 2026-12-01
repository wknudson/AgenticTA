/**
 * The class tab bar: one row, one tab per page (and per agent), in this order:
 *
 *   Home | Library | Calendar | Check-ins | Insights | Materials | Approvals (live pending count)
 *   | Class (sub-tabs: Students, Grades, Metrics)
 *
 * Agent tabs come from components/agents/registry.tsx; Check-ins slots in after Calendar.
 * On phones the row scrolls sideways (icon over label), so no tab is hidden.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ClipboardCheck, House, Users, type LucideIcon } from 'lucide-react';
import type { ViewState } from '../types';
import { AGENT_TABS } from './agents/registry';
import { countPendingApprovals } from '../services/classOverviewApi';

interface SubTab {
  view: ViewState;
  label: string;
}

interface ClassTab {
  id: string;
  label: string;
  icon: LucideIcon;
  /** The first is where the tab opens; more than one shows a second row (Class only). */
  tabs: SubTab[];
  /** Other views that keep this tab highlighted (e.g. a check-in's page). */
  alsoActiveFor?: ViewState[];
}

const agentTab = (view: string): ClassTab[] =>
  AGENT_TABS.filter((t) => t.view === view).map((t) => ({
    id: t.view, label: t.label, icon: t.icon, tabs: [{ view: t.view, label: t.label }],
  }));

const BEFORE_CHECKINS = ['AGENT_LIBRARY', 'AGENT_SCHEDULER'];

export const CLASS_TABS: ClassTab[] = [
  { id: 'home', label: 'Home', icon: House, tabs: [{ view: 'HOME', label: 'Home' }] },
  ...BEFORE_CHECKINS.flatMap(agentTab),
  {
    id: 'checkins',
    label: 'Check-ins',
    icon: ClipboardCheck,
    tabs: [{ view: 'CHECKINS', label: 'Check-ins' }],
    alsoActiveFor: ['CHECKIN_NEW', 'ASSIGNMENT_VIEW'],
  },
  ...AGENT_TABS.filter((t) => !BEFORE_CHECKINS.includes(t.view)).flatMap((t) => agentTab(t.view)),
  {
    id: 'class',
    label: 'Class',
    icon: Users,
    tabs: [
      { view: 'CLASS_INFO', label: 'Students' },
      { view: 'GRADES', label: 'Grades' },
      { view: 'METRICS', label: 'Metrics' },
    ],
  },
];

export function tabForView(view: ViewState): ClassTab | undefined {
  return CLASS_TABS.find((g) => g.tabs.some((t) => t.view === view) || g.alsoActiveFor?.includes(view));
}

const POLL_MS = 30_000;

/**
 * Pending approvals for the class: refreshed on class change, whenever `refreshKey` changes
 * (the current view, so it updates after deciding or creating an approval), on window focus,
 * and every 30 s while the page is visible. null = unknown (service down, or still loading).
 */
export function usePendingApprovals(classId: number, refreshKey?: unknown): number | null {
  const [count, setCount] = useState<number | null>(null);
  const seq = useRef(0);

  const refresh = useCallback(() => {
    const mine = ++seq.current;
    countPendingApprovals(classId)
      .then((n) => { if (seq.current === mine) setCount(n); })
      .catch(() => { if (seq.current === mine) setCount(null); });
  }, [classId]);

  useEffect(() => { setCount(null); }, [classId]);
  useEffect(() => { refresh(); }, [refresh, refreshKey]);

  useEffect(() => {
    const visible = () => document.visibilityState === 'visible';
    const onFocus = () => refresh();
    const onVisibility = () => { if (visible()) refresh(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    const timer = window.setInterval(() => { if (visible()) refresh(); }, POLL_MS);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(timer);
    };
  }, [refresh]);

  return count;
}

interface ClassTabsProps {
  classId: number;
  currentView: ViewState;
  onViewChange: (view: ViewState) => void;
}

const focusRing = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ba3638] focus-visible:ring-offset-1';

const ClassTabs: React.FC<ClassTabsProps> = ({ classId, currentView, onViewChange }) => {
  const pending = usePendingApprovals(classId, currentView);
  const active = tabForView(currentView);
  // Clicking Class goes back to the sub-page you last had open in it (Students by default).
  const lastPage = useRef<Record<string, ViewState>>({});
  useEffect(() => {
    if (active && active.tabs.some((t) => t.view === currentView)) lastPage.current[active.id] = currentView;
  }, [active, currentView]);

  // Phones: keep the active tab in view when the row scrolls.
  const activeRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    activeRef.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [active?.id]);

  const badgeText = (n: number) => (n > 99 ? '99+' : String(n));

  return (
    <div className="bg-gray-50 border-b border-gray-100">
      <nav aria-label="Class sections" className="pt-2 pb-2">
        {/* One row. Phones: it scrolls sideways, icon over label; nothing is hidden. */}
        <ul className="flex gap-0.5 overflow-x-auto overscroll-x-contain px-4 sm:px-6 lg:px-8 sm:gap-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {CLASS_TABS.map((g) => {
            const isActive = active?.id === g.id;
            const Icon = g.icon;
            // The badge now lives on Teaching Improvements (its review queue covers every
            // pending approval across the class, same data `usePendingApprovals` reads);
            // Approvals itself no longer shows a separate count.
            const badge = g.id === 'AGENT_TEACHING_IMPROVEMENTS' && pending ? pending : 0;
            return (
              <li key={g.id} className="shrink-0">
                <button
                  type="button"
                  ref={isActive ? activeRef : undefined}
                  onClick={() => onViewChange(lastPage.current[g.id] ?? g.tabs[0].view)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex flex-col items-center gap-0.5 rounded-lg border min-w-[3.75rem] px-2 py-1.5 text-[11px] leading-tight font-medium transition-colors sm:min-w-0 sm:flex-row sm:gap-2 sm:px-4 sm:py-2 sm:text-sm ${focusRing} ${
                    isActive
                      ? 'bg-white text-black shadow-sm border-gray-200'
                      : 'border-transparent text-gray-600 hover:text-black hover:bg-white/70'
                  }`}
                >
                  <span className="relative inline-flex">
                    <Icon className="w-5 h-5 sm:w-4 sm:h-4" aria-hidden="true" />
                    {badge > 0 && (
                      <span
                        aria-hidden="true"
                        className="sm:hidden absolute -top-1.5 -right-2.5 min-w-[1.1rem] h-[1.1rem] px-1 rounded-full bg-[#ba3638] text-white text-[10px] font-semibold leading-[1.1rem] text-center"
                      >
                        {badgeText(badge)}
                      </span>
                    )}
                  </span>
                  <span className="whitespace-nowrap">{g.label}</span>
                  {badge > 0 && (
                    <>
                      <span
                        aria-hidden="true"
                        className="hidden sm:inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1.5 rounded-full bg-[#ba3638] text-white text-xs font-semibold"
                      >
                        {badgeText(badge)}
                      </span>
                      <span className="sr-only">, {badge} pending</span>
                    </>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      {active && active.tabs.length > 1 && (
        <nav aria-label={`${active.label} pages`} className="px-4 sm:px-6 lg:px-8 pb-2">
          <ul className="flex flex-wrap gap-1 border-t border-gray-200 pt-2">
            {active.tabs.map((t) => {
              const isCurrent = currentView === t.view;
              return (
                <li key={t.view}>
                  <button
                    type="button"
                    onClick={() => onViewChange(t.view)}
                    aria-current={isCurrent ? 'page' : undefined}
                    className={`px-3 py-1.5 rounded-full text-[13px] sm:text-sm font-medium whitespace-nowrap transition-colors ${focusRing} ${
                      isCurrent ? 'bg-gray-900 text-white' : 'text-gray-600 hover:text-black hover:bg-white'
                    }`}
                  >
                    {t.label}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
      )}
    </div>
  );
};

export default ClassTabs;

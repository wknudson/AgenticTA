/**
 * Top-level teacher navigation shell: one row, exactly 6 items —
 *
 *   Home | Class | Modules | Teaching Improvements | Library | Calendar
 *
 * This supersedes the old row in components/ClassTabs.tsx (Home | Library | Calendar | Check-ins
 * | Games | Insights | Materials | Approvals | Class). "Class" keeps the old Students / Grades /
 * Metrics pages as sub-tabs underneath it, the same way ClassTabs.tsx did.
 *
 * There is no standalone "Approvals" item any more. Pending-review counts instead show as a
 * small badge on whichever item now owns that review queue:
 *   - Modules: module publish review (today's "New check-in" unit-package approval).
 *   - Teaching Improvements: whatever else is waiting on the teacher there.
 *   - Calendar: calendar-publish approvals.
 * Pass those counts in via the `badges` prop (keyed by nav item id) — this component has no
 * opinion on where the numbers come from.
 *
 * View-constant / integration contract (read before wiring this into App.tsx):
 *   - 'HOME' and 'CLASS_INFO' / 'GRADES' / 'METRICS' already exist in ../../types.ts and are
 *     reused as-is for Home and Class.
 *   - 'AGENT_LIBRARY' and 'AGENT_SCHEDULER' already exist (components/agents/registry.tsx) and
 *     are reused as-is for Library and Calendar.
 *   - 'AGENT_MODULES' and 'AGENT_TEACHING_IMPROVEMENTS' are NEW view constants this consolidation
 *     needs. They are not yet added to AGENT_TABS in registry.tsx (that's for the integration
 *     pass once the Modules and Teaching Improvements panels exist) but they already typecheck
 *     against ViewState, since it accepts any `AGENT_${string}` literal.
 * See README.md in this folder for the full rationale and the expected top-level component
 * signature for each new workspace.
 *
 * NOTE: not wired into App.tsx yet. A later integration pass swaps ClassTabs for this component
 * once every workspace team's panel lands; until then this is a self-contained shell.
 */
import React, { useEffect, useRef } from 'react';
import { CalendarDays, FolderOpen, House, LayoutGrid, TrendingUp, Users, type LucideIcon } from 'lucide-react';
import type { ViewState } from '../../types';

export type TeacherNavId = 'home' | 'class' | 'modules' | 'teaching-improvements' | 'library' | 'calendar';

interface NavSubTab {
  view: ViewState;
  label: string;
}

export interface TeacherNavItem {
  id: TeacherNavId;
  label: string;
  icon: LucideIcon;
  /** Sub-pages under this item; the first is where clicking the item itself opens to. */
  tabs: NavSubTab[];
}

/** In display order. Exactly 6 — do not add an "Approvals" entry here; see file header. */
export const TEACHER_NAV_ITEMS: TeacherNavItem[] = [
  { id: 'home', label: 'Home', icon: House, tabs: [{ view: 'HOME', label: 'Home' }] },
  {
    id: 'class', label: 'Class', icon: Users,
    tabs: [
      { view: 'CLASS_INFO', label: 'Students' },
      { view: 'GRADES', label: 'Grades' },
      { view: 'METRICS', label: 'Metrics' },
    ],
  },
  { id: 'modules', label: 'Modules', icon: LayoutGrid, tabs: [{ view: 'AGENT_MODULES', label: 'Modules' }] },
  {
    id: 'teaching-improvements', label: 'Teaching Improvements', icon: TrendingUp,
    tabs: [{ view: 'AGENT_TEACHING_IMPROVEMENTS', label: 'Teaching Improvements' }],
  },
  { id: 'library', label: 'Library', icon: FolderOpen, tabs: [{ view: 'AGENT_LIBRARY', label: 'Library' }] },
  { id: 'calendar', label: 'Calendar', icon: CalendarDays, tabs: [{ view: 'AGENT_SCHEDULER', label: 'Calendar' }] },
];

export function teacherNavItemForView(view: ViewState): TeacherNavItem | undefined {
  return TEACHER_NAV_ITEMS.find((item) => item.tabs.some((t) => t.view === view));
}

interface TeacherNavProps {
  currentView: ViewState;
  onNavigate: (view: ViewState) => void;
  /** Small pending-count badges, keyed by nav item id. Omit or 0 = no badge shown. */
  badges?: Partial<Record<TeacherNavId, number>>;
}

const focusRing = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ba3638] focus-visible:ring-offset-1';
const badgeText = (n: number) => (n > 99 ? '99+' : String(n));

/**
 * Renders the 6-item row, plus a second row of sub-tabs when the active item has more than one
 * (only "Class" does today). Styling and interaction (scroll-into-view on phones, remembering
 * the last sub-page visited) follow the existing ClassTabs.tsx conventions.
 */
const TeacherNav: React.FC<TeacherNavProps> = ({ currentView, onNavigate, badges }) => {
  const active = teacherNavItemForView(currentView);
  // Clicking a multi-tab item (Class) goes back to the sub-page you last had open in it.
  const lastPage = useRef<Record<string, ViewState>>({});
  useEffect(() => {
    if (active && active.tabs.some((t) => t.view === currentView)) lastPage.current[active.id] = currentView;
  }, [active, currentView]);

  // Phones: keep the active item in view when the row scrolls.
  const activeRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    activeRef.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [active?.id]);

  return (
    <div className="bg-gray-50 border-b border-gray-100">
      <nav aria-label="Teacher sections" className="pt-2 pb-2">
        {/* One row. Phones: it scrolls sideways, icon over label; nothing is hidden. */}
        <ul className="flex gap-0.5 overflow-x-auto overscroll-x-contain px-4 sm:px-6 lg:px-8 sm:gap-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {TEACHER_NAV_ITEMS.map((item) => {
            const isActive = active?.id === item.id;
            const Icon = item.icon;
            const badge = badges?.[item.id] ?? 0;
            return (
              <li key={item.id} className="shrink-0">
                <button
                  type="button"
                  ref={isActive ? activeRef : undefined}
                  onClick={() => onNavigate(lastPage.current[item.id] ?? item.tabs[0].view)}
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
                  <span className="whitespace-nowrap">{item.label}</span>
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
                    onClick={() => onNavigate(t.view)}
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

export default TeacherNav;

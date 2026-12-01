/**
 * The agent tabs in the teacher dashboard, one tab per agent. components/nav/TeacherNav.tsx (the
 * 6-item Home | Class | Modules | Teaching Improvements | Library | Calendar nav), the Home page
 * (components/home/TeacherHome.tsx) and App.tsx read this list, so adding or renaming a panel
 * only touches this file and your own panel file.
 */
import React from 'react';
import {
  CalendarDays, ClipboardList, FolderOpen, Gamepad2, Inbox, Layers, Lightbulb, RefreshCw, Users,
  type LucideIcon,
} from 'lucide-react';
import type { ViewState } from '../../types';
import ApprovalsInbox from './ApprovalsInbox';
import GamesPanel from './GamesPanel';
import InsightsPanel from './InsightsPanel';
import LibraryPanel from './LibraryPanel';
import MaterialsPanel from './MaterialsPanel';
import SchedulerPanel from './SchedulerPanel';
import ClassWorkspace from '../class/ClassWorkspace';
import ModulesWorkspace from '../modules/ModulesWorkspace';
import ImprovementsWorkspace from '../improvements/ImprovementsWorkspace';

export interface AgentPanelProps {
  classId: number;
  teacherId: number;
  teacherToken?: string;
  /**
   * Navigation: open "New check-in" with this Library unit preselected (null = no preference)
   * and, optionally, this lesson day (YYYY-MM-DD). App.tsx wires these.
   */
  onStartCheckin?: (unit: string | null, lessonDate?: string) => void;
  /** Open a published check-in's page (Check-ins > the check-in). */
  onOpenCheckin?: (assignmentId: number) => void;
  /** Open the before-class briefing on this check-in. */
  onOpenBriefing?: (assignmentId: number) => void;
  onOpenApprovals?: () => void;
  /** Jump to any other tab (any ViewState), e.g. the Teaching Improvements review queue
   *  linking out to Calendar or Games for a publication that's decided in that workspace. */
  onNavigateView?: (view: ViewState) => void;
}

export interface AgentTab {
  view: `AGENT_${string}`;
  label: string;
  icon: LucideIcon;
  /** One plain sentence on what the agent does (the Home page's assistant cards). */
  blurb: string;
  component: React.FC<AgentPanelProps>;
}

/**
 * Every agent panel, keyed by its `AGENT_${string}` view. `AGENT_CLASS`, `AGENT_MODULES` and
 * `AGENT_TEACHING_IMPROVEMENTS` are the three new consolidated workspaces reachable from
 * TeacherNav's 6-item row; `AGENT_GAMES`/`AGENT_INSIGHTS`/`AGENT_MATERIALS` stay registered
 * (and therefore still reachable via `findAgentTab`/direct `setView`, e.g. the briefing deep
 * link) even though TeacherNav no longer surfaces them as their own top-level tabs. Same for
 * `AGENT_APPROVALS`: no nav item links to it any more (its badge moved to Teaching
 * Improvements), but several flows still `setView('AGENT_APPROVALS')` directly after
 * publishing, so it stays registered/reachable.
 */
export const AGENT_TABS: AgentTab[] = [
  {
    view: 'AGENT_LIBRARY', label: 'Library', icon: FolderOpen, component: LibraryPanel,
    blurb: 'Files your handouts, notes and tests by unit, and flags anything it isn\'t sure about.',
  },
  {
    view: 'AGENT_SCHEDULER', label: 'Calendar', icon: CalendarDays, component: SchedulerPanel,
    blurb: 'Builds the class calendar from your files and suggests a lesson day for each check-in.',
  },
  {
    view: 'AGENT_CLASS', label: 'Class', icon: Users, component: ClassWorkspace,
    blurb: 'Manage the roster and see completion, practice, and check-in results per student.',
  },
  {
    view: 'AGENT_MODULES', label: 'Modules', icon: Layers, component: ModulesWorkspace,
    blurb: 'Prepare one lesson in one place: source materials, practice games, check-in questions and the tutor, reviewed and published together.',
  },
  {
    view: 'AGENT_TEACHING_IMPROVEMENTS', label: 'Teaching Improvements', icon: ClipboardList, component: ImprovementsWorkspace,
    blurb: 'One place to go from a recurring misconception to a reviewed, published update — plus every pending approval across the class.',
  },
  {
    view: 'AGENT_GAMES', label: 'Games', icon: Gamepad2, component: GamesPanel,
    blurb: 'Makes extra study games on any topic for students to practice with, and shows which cards they miss.',
  },
  {
    view: 'AGENT_INSIGHTS', label: 'Insights', icon: Lightbulb, component: InsightsPanel,
    blurb: 'Finds what students got wrong and writes a short briefing before class.',
  },
  {
    view: 'AGENT_MATERIALS', label: 'Materials', icon: RefreshCw, component: MaterialsPanel,
    blurb: 'Suggests updates to your materials based on how students did.',
  },
  {
    view: 'AGENT_APPROVALS', label: 'Approvals', icon: Inbox,
    component: ({ classId }) => <ApprovalsInbox classId={classId} />,
    blurb: 'Everything an assistant wants to publish waits here for your OK.',
  },
];

export const findAgentTab = (view: string): AgentTab | undefined => AGENT_TABS.find((t) => t.view === view);

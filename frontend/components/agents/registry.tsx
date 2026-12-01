/**
 * The agent tabs in the teacher dashboard, one tab per agent.  ClassTabs.tsx, the class Home page
 * (components/home/ClassHome.tsx) and App.tsx read this list, so adding or renaming a panel only
 * touches this file and your own panel file. Home, Check-ins and Class are not agent panels;
 * ClassTabs.tsx places them around these.
 */
import React from 'react';
import { CalendarDays, ClipboardList, FolderOpen, Gamepad2, Inbox, Lightbulb, RefreshCw, type LucideIcon } from 'lucide-react';
import type { ViewState } from '../../types';
import ApprovalsInbox from './ApprovalsInbox';
import GamesPanel from './GamesPanel';
import InsightsPanel from './InsightsPanel';
import LibraryPanel from './LibraryPanel';
import MaterialsPanel from './MaterialsPanel';
import SchedulerPanel from './SchedulerPanel';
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

/** In tab order; Check-ins (CHECKINS) sits between Calendar and Games. */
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
    view: 'AGENT_TEACHING_IMPROVEMENTS', label: 'Teaching Improvements', icon: ClipboardList, component: ImprovementsWorkspace,
    blurb: 'One place to go from a recurring misconception to a reviewed, published update — plus every pending approval across the class.',
  },
  {
    view: 'AGENT_APPROVALS', label: 'Approvals', icon: Inbox,
    component: ({ classId }) => <ApprovalsInbox classId={classId} />,
    blurb: 'Everything an assistant wants to publish waits here for your OK.',
  },
];

export const findAgentTab = (view: string): AgentTab | undefined => AGENT_TABS.find((t) => t.view === view);

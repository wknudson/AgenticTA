import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { Assignment } from '../types';
import CheckinOverview from './checkin/CheckinOverview';
import CheckinSettingsForm from './checkin/CheckinSettingsForm';

interface AssignmentViewProps {
  /** A unit check-in (mode 'checkin'); the only kind of assignment there is now. */
  assignment: Assignment;
  classId: number;
  /** "← Check-ins". */
  onBack?: () => void;
  /** Open the before-class briefing for this check-in. */
  onOpenBriefing?: () => void;
  /** Called after the settings form saves (refetch the check-in list). */
  onCheckinSettingsSaved?: () => void;
}

function studentLoginUrl(classId: number, assignmentId: string | number): string {
  return `${typeof window !== 'undefined' ? window.location.origin : ''}/student/login?class=${classId}&assignment=${assignmentId}`;
}

function CopyStudentLinkButton({ classId, assignmentId }: { classId: number; assignmentId: string }) {
  const [copied, setCopied] = React.useState(false);
  const fullUrl = studentLoginUrl(classId, assignmentId);
  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = fullUrl;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };
  return (
    <button
      type="button"
      onClick={handleCopy}
      className={`p-2 rounded-lg shrink-0 ${copied ? 'text-green-600 bg-green-50' : 'text-gray-500 hover:bg-gray-100'}`}
      title={copied ? 'Copied!' : 'Copy student link'}
      aria-label={copied ? 'Student link copied' : 'Copy student link'}
    >
      <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
        <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
      </svg>
    </button>
  );
}

/** A check-in's page: class progress + what it was built with (CheckinOverview), Edit, Share link. */
const AssignmentView: React.FC<AssignmentViewProps> = ({
  assignment,
  classId,
  onBack,
  onOpenBriefing,
  onCheckinSettingsSaved,
}) => {
  const [showCheckinSettings, setShowCheckinSettings] = React.useState(false);
  return (
    <>
      <div className="space-y-4 lg:space-y-6 animate-fadeIn">
        {onBack && (
          <button type="button" onClick={onBack} className="inline-flex items-center gap-1 text-sm text-gray-600 hover:text-black">
            <ArrowLeft className="w-4 h-4" aria-hidden="true" /> Check-ins
          </button>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-2xl sm:text-3xl font-bold text-black break-words min-w-0">{assignment.title}</h2>
          <div className="flex items-center gap-3 shrink-0">
            <div className="flex items-center gap-1">
              <span className="text-xs text-gray-500">Share with students:</span>
              <CopyStudentLinkButton classId={classId} assignmentId={assignment.id} />
            </div>
            <button
              type="button"
              onClick={() => setShowCheckinSettings(true)}
              className="px-4 py-2.5 rounded-2xl font-semibold text-sm border border-gray-300 text-gray-700 hover:bg-gray-50 transition-colors"
            >
              Edit
            </button>
          </div>
        </div>

        <div className="bg-white border border-gray-200 rounded-3xl p-5 sm:p-8 shadow-sm">
          <CheckinOverview classId={classId} assignmentId={Number(assignment.id)} onOpenBriefing={onOpenBriefing} />
        </div>
      </div>
      {showCheckinSettings && (
        <CheckinSettingsForm
          classId={classId}
          assignmentId={Number(assignment.id)}
          onClose={() => setShowCheckinSettings(false)}
          onSaved={() => onCheckinSettingsSaved?.()}
        />
      )}
    </>
  );
};

export default AssignmentView;

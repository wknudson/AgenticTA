import React, { useState, useEffect, useMemo } from 'react';
import { fetchClassGrades, type AssignmentGradeSummary } from '../services/api';
import { ChevronDown } from './Icons';
import { SIGNAL_META, fmtSignal } from './learningSignals';

type StudentGrade = AssignmentGradeSummary['students'][number];

/** "Fixed with help" is empty on a check-in when the student got everything right the first time. */
function fmtFixedWithHelp(s: Pick<StudentGrade, 'fixedWithHelp' | 'firstTryAccuracy'>): string {
  if (s.fixedWithHelp == null && s.firstTryAccuracy != null && Math.round(s.firstTryAccuracy) >= 100) {
    return 'Nothing to fix';
  }
  return fmtSignal(s.fixedWithHelp);
}

interface TeacherGradesProps {
  classId: number;
  /** Not used: check-ins are edited from the unit workflow, not here. Kept so callers don't change. */
  teacherId?: number;
  /** When set, grades load via the admin API */
  adminToken?: string;
}

/** Check-in grades: completion plus learning signals for every unit check-in in the class. */
const TeacherGrades: React.FC<TeacherGradesProps> = ({ classId, adminToken }) => {
  const ASSIGNMENTS_PER_PAGE = 6;
  const [assignments, setAssignments] = useState<AssignmentGradeSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openIds, setOpenIds] = useState<Set<number>>(new Set());
  const [assignmentPage, setAssignmentPage] = useState(1);
  const [assignmentSearch, setAssignmentSearch] = useState('');
  const [dueDateSort, setDueDateSort] = useState<'none' | 'latest' | 'oldest'>('none');
  const [animationTick, setAnimationTick] = useState(0);
  const [selectedStudentDetail, setSelectedStudentDetail] = useState<{
    assignmentName: string;
    maxPoints: number;
    student: StudentGrade;
  } | null>(null);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchClassGrades(classId, adminToken ? { adminToken } : undefined)
      .then((data) => {
        if (!cancelled) setAssignments(data);
      })
      .catch(() => {
        if (!cancelled) setError('Failed to load grades.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [classId, adminToken]);

  const filteredAssignments = useMemo(() => {
    const search = assignmentSearch.trim().toLowerCase();
    const filtered = assignments.filter(
      (a) =>
        !search ||
        a.assignmentName.toLowerCase().includes(search) ||
        (a.unit || '').toLowerCase().includes(search)
    );
    if (dueDateSort === 'none') return filtered;
    return [...filtered].sort((a, b) => {
      const aDate = a.dueDate ? new Date(a.dueDate).getTime() : null;
      const bDate = b.dueDate ? new Date(b.dueDate).getTime() : null;
      if (aDate == null && bDate == null) return 0;
      if (aDate == null) return 1;
      if (bDate == null) return -1;
      return dueDateSort === 'latest' ? bDate - aDate : aDate - bDate;
    });
  }, [assignments, assignmentSearch, dueDateSort]);

  const totalAssignmentPages = Math.max(1, Math.ceil(filteredAssignments.length / ASSIGNMENTS_PER_PAGE));
  const paginatedAssignments = filteredAssignments.slice(
    (assignmentPage - 1) * ASSIGNMENTS_PER_PAGE,
    assignmentPage * ASSIGNMENTS_PER_PAGE
  );

  useEffect(() => {
    setAssignmentPage(1);
  }, [classId, assignmentSearch, dueDateSort]);

  useEffect(() => {
    setAnimationTick((v) => v + 1);
  }, [assignmentSearch, dueDateSort, assignmentPage]);

  useEffect(() => {
    if (assignmentPage > totalAssignmentPages) {
      setAssignmentPage(totalAssignmentPages);
    }
  }, [assignmentPage, totalAssignmentPages]);

  const toggle = (id: number) => {
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const formatDate = (dateStr: string | null) => {
    if (!dateStr) return '—';
    return new Date(dateStr).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };
  const fmtPercent = fmtSignal;
  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="w-8 h-8 border-4 border-gray-200 border-t-[#ba3638] rounded-full animate-spin" />
      </div>
    );
  }

  if (error) {
    return <p className="text-red-500 text-center py-10">{error}</p>;
  }

  return (
    <div className="space-y-6 animate-fadeIn">
      <h2 className="text-4xl font-bold text-black">Grades</h2>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={assignmentSearch}
          onChange={(e) => setAssignmentSearch(e.target.value)}
          placeholder="Search check-ins or units..."
          className="px-3 py-2 rounded-lg border border-gray-300 bg-white text-sm text-gray-700"
        />
        <select
          value={dueDateSort}
          onChange={(e) => setDueDateSort(e.target.value as 'none' | 'latest' | 'oldest')}
          className="px-3 py-2 rounded-lg border border-gray-300 bg-white text-sm text-gray-700"
        >
          <option value="none">Sort: Default</option>
          <option value="latest">Due Date: Latest to Oldest</option>
          <option value="oldest">Due Date: Oldest to Latest</option>
        </select>
      </div>

      {filteredAssignments.length === 0 ? (
        <p className="text-gray-400 italic">No check-ins yet.</p>
      ) : (
        <div className="space-y-3">
          {paginatedAssignments.map((a) => {
            const isOpen = openIds.has(a.assignmentId);
            // Check-ins are graded on completion; a grade row exists once the student starts.
            const completeCount = a.students.filter((s) => s.letterGrade === 'Complete').length;
            const totalStudents = a.students.length;

            return (
              <div
                key={`${a.assignmentId}-${animationTick}`}
                className="bg-white border border-gray-200 rounded-2xl shadow-sm overflow-hidden animate-fadeIn transition-all duration-300"
              >
                {/* Accordion header */}
                <button
                  type="button"
                  onClick={() => toggle(a.assignmentId)}
                  className="w-full flex items-center justify-between px-5 py-4 text-left hover:bg-gray-50 transition-colors"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-black truncate">
                      {a.assignmentName}
                    </p>
                    <p className="text-xs text-gray-500 mt-0.5">
                      {a.unit ? `Unit: ${a.unit}` : 'Check-in'} &middot; {a.maxPoints} pts
                      {a.dueDate && <> &middot; Due: {formatDate(a.dueDate)}</>}
                      {' '}&middot; {completeCount}/{totalStudents} complete
                    </p>
                  </div>
                  <ChevronDown
                    className={`w-5 h-5 text-gray-400 transition-transform flex-shrink-0 ml-3 ${isOpen ? 'rotate-180' : ''}`}
                  />
                </button>

                {/* Accordion body */}
                {isOpen && (
                  <div className="border-t border-gray-100 px-5 pb-4">
                    {a.students.length === 0 ? (
                      <p className="text-gray-400 text-sm italic py-3">No students enrolled.</p>
                    ) : (
                      <>
                        <div className="overflow-x-auto -mx-1 px-1">
                        <table className="w-full text-sm mt-2">
                          <thead>
                            <tr className="text-left text-gray-500 border-b border-gray-100">
                              <th className="py-2 pr-4 font-medium">Student</th>
                              <th className="py-2 pr-4 font-medium">Started</th>
                              <th className="py-2 pr-4 font-medium">Grade</th>
                              <th className="py-2 pr-4 font-medium">Completion</th>
                              <th className="py-2 pr-4 font-medium whitespace-nowrap" title={SIGNAL_META.firstTryAccuracy.help}>
                                First try
                              </th>
                              <th className="py-2 font-medium whitespace-nowrap">Last activity</th>
                            </tr>
                          </thead>
                          <tbody>
                            {a.students.map((s) => (
                              <tr
                                key={s.studentId}
                                className="border-b border-gray-50 last:border-0 hover:bg-gray-50 cursor-pointer"
                                onClick={() =>
                                  setSelectedStudentDetail({
                                    assignmentName: a.assignmentName,
                                    maxPoints: a.maxPoints,
                                    student: s,
                                  })
                                }
                              >
                                <td className="py-2.5 pr-4 text-gray-900 whitespace-nowrap">
                                  {s.lastName}, {s.firstName}
                                </td>
                                <td className="py-2.5 pr-4">
                                  {s.submitted ? (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-green-50 text-green-700">
                                      Yes
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-500">
                                      No
                                    </span>
                                  )}
                                </td>
                                <td className="py-2.5 pr-4 text-gray-900 font-medium">
                                  {s.letterGrade ?? '—'}
                                </td>
                                <td className="py-2.5 pr-4 text-gray-700 whitespace-nowrap">
                                  {s.pointsEarned != null
                                    ? `${s.pointsEarned}/${a.maxPoints} (${fmtPercent(s.percentage)})`
                                    : '—'}
                                </td>
                                <td className="py-2.5 pr-4 text-gray-700">{fmtSignal(s.firstTryAccuracy)}</td>
                                <td className="py-2.5 text-gray-500 whitespace-nowrap">
                                  {formatDate(s.submissionDate)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        </div>
                        <div className="mt-3 flex flex-wrap gap-2 text-xs">
                          <span className="inline-flex items-center px-2 py-1 rounded-full bg-gray-100 text-gray-700 font-medium">
                            Avg completion: {fmtPercent(a.averages?.accuracy)}
                          </span>
                          {(['practiceMastery', 'firstTryAccuracy', 'fixedWithHelp'] as const).map((field) => {
                            const meta = SIGNAL_META[field === 'practiceMastery' ? 'practice' : field];
                            return (
                              <span
                                key={field}
                                title={meta.help}
                                className={`inline-flex items-center px-2 py-1 rounded-full font-medium ${meta.badge}`}
                              >
                                {meta.label}: {fmtPercent(a.averages?.[field])}
                              </span>
                            );
                          })}
                          <span
                            title={SIGNAL_META.understanding.help}
                            className={`inline-flex items-center px-2 py-1 rounded-full font-medium ${SIGNAL_META.understanding.badge}`}
                          >
                            Understanding: {fmtPercent(a.averages?.understanding)}
                          </span>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          {totalAssignmentPages > 1 && (
            <div className="pt-2 flex items-center justify-between">
              <p className="text-xs text-gray-500">
                Page {assignmentPage} of {totalAssignmentPages}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAssignmentPage((p) => Math.max(1, p - 1))}
                  disabled={assignmentPage === 1}
                  className="px-3 py-1.5 text-xs rounded-lg border border-gray-300 bg-white text-gray-700 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Previous
                </button>
                <button
                  type="button"
                  onClick={() => setAssignmentPage((p) => Math.min(totalAssignmentPages, p + 1))}
                  disabled={assignmentPage === totalAssignmentPages}
                  className="px-3 py-1.5 text-xs rounded-lg border border-gray-300 bg-white text-gray-700 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {selectedStudentDetail && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setSelectedStudentDetail(null)}
        >
          <div
            className="w-full max-w-lg bg-white rounded-2xl shadow-xl border border-gray-100 p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-black">
                  {selectedStudentDetail.student.firstName} {selectedStudentDetail.student.lastName}
                </h3>
                <p className="text-sm text-gray-600 mt-1">{selectedStudentDetail.assignmentName}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedStudentDetail(null)}
                className="text-gray-500 hover:text-gray-700"
                aria-label="Close"
              >
                x
              </button>
            </div>

            {!selectedStudentDetail.student.submitted ? (
              <p className="text-sm text-gray-600">
                This student has not started the check-in yet.
              </p>
            ) : (
              (() => {
                const { student, maxPoints } = selectedStudentDetail;
                const signalCards: Array<{ label: string; help: string; value: string }> = [
                  { label: SIGNAL_META.practice.label, help: SIGNAL_META.practice.help, value: fmtSignal(student.practiceMastery) },
                  {
                    label: SIGNAL_META.firstTryAccuracy.label,
                    help: SIGNAL_META.firstTryAccuracy.help,
                    value: fmtSignal(student.firstTryAccuracy),
                  },
                  {
                    label: SIGNAL_META.fixedWithHelp.label,
                    help: SIGNAL_META.fixedWithHelp.help,
                    value: fmtFixedWithHelp(student),
                  },
                  {
                    label: SIGNAL_META.understanding.label,
                    help: SIGNAL_META.understanding.help,
                    value: fmtSignal(student.understandingScore),
                  },
                ];
                return (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                      <div className="rounded-xl bg-gray-50 border border-gray-100 p-3">
                        <p className="text-gray-500">Grade</p>
                        <p className="font-semibold text-black">{student.letterGrade ?? '—'}</p>
                      </div>
                      <div className="rounded-xl bg-gray-50 border border-gray-100 p-3">
                        <p className="text-gray-500">Completion</p>
                        <p className="font-semibold text-black">
                          {student.pointsEarned != null
                            ? `${student.pointsEarned}/${maxPoints} (${fmtPercent(student.percentage)})`
                            : '—'}
                        </p>
                      </div>
                      {signalCards.map((card) => (
                        <div key={card.label} className="rounded-xl bg-gray-50 border border-gray-100 p-3" title={card.help}>
                          <p className="text-gray-500">{card.label}</p>
                          <p className="font-semibold text-black">{card.value}</p>
                        </div>
                      ))}
                      <div className="rounded-xl bg-gray-50 border border-gray-100 p-3 sm:col-span-2">
                        <p className="text-gray-500">Last activity</p>
                        <p className="font-semibold text-black">{formatDate(student.submissionDate)}</p>
                      </div>
                    </div>
                    <p className="text-xs text-gray-500">
                      The grade is completion: every question answered and every miss fixed with the tutor. Getting questions
                      wrong never lowers it.
                    </p>
                  </div>
                );
              })()
            )}
          </div>
        </div>
      )}

    </div>
  );
};

export default TeacherGrades;

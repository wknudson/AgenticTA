/**
 * The Class workspace: roster management, class-wide completion/practice/check-in performance,
 * and a per-student profile. Consolidates the old Students/Grades/Metrics sub-tabs
 * (components/ClassInfo.tsx + StudentPasswordsCard.tsx, components/TeacherGrades.tsx,
 * components/TeacherMetrics.tsx) into one workspace instead of three.
 *
 * Shaped as an agent panel (components/agents/registry.tsx's AgentPanelProps) so the integration
 * pass can register it as `{ view: 'AGENT_CLASS', label: 'Class', component: ClassWorkspace, ... }`
 * in AGENT_TABS and have ClassTabs.tsx drop its old 'class' entry (Students/Grades/Metrics
 * sub-tabs) in favor of this single tab. See README.md in this folder.
 *
 * Reuses existing roster/grades/metrics UI and endpoints wholesale rather than rewriting them;
 * the only new surface is the student profile's standalone practice-game results (StudentProfile.tsx).
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { AgentPanelProps } from '../agents/registry';
import StudentPasswordsCard from '../StudentPasswordsCard';
import TeacherGrades from '../TeacherGrades';
import TeacherMetrics from '../TeacherMetrics';
import StudentProfile from './StudentProfile';
import { fetchClassMetricStudents, type ClassMetricStudentSummary } from '../../services/api';

type Section = 'roster' | 'performance';

const ClassWorkspace: React.FC<AgentPanelProps> = ({ classId, teacherId, onNavigateView }) => {
  const [section, setSection] = useState<Section>('roster');
  const [students, setStudents] = useState<ClassMetricStudentSummary[]>([]);
  const [studentsError, setStudentsError] = useState<string | null>(null);
  const [studentsRefreshKey, setStudentsRefreshKey] = useState(0);
  const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null);
  const [studentSearch, setStudentSearch] = useState('');

  const loadStudents = useCallback(() => {
    let cancelled = false;
    fetchClassMetricStudents(classId)
      .then((rows) => { if (!cancelled) { setStudents(rows); setStudentsError(null); } })
      .catch((err) => { if (!cancelled) setStudentsError(err instanceof Error ? err.message : 'Failed to load the roster.'); });
    return () => { cancelled = true; };
  }, [classId]);

  useEffect(() => loadStudents(), [loadStudents, studentsRefreshKey]);

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return students;
    return students.filter((s) => `${s.firstName} ${s.lastName} ${s.username}`.toLowerCase().includes(q));
  }, [students, studentSearch]);

  const selectedStudent = students.find((s) => s.studentId === selectedStudentId) ?? null;

  if (selectedStudent) {
    return <StudentProfile classId={classId} student={selectedStudent} onBack={() => setSelectedStudentId(null)} />;
  }

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h2 className="text-4xl font-bold text-black">Class</h2>
          {onNavigateView && (
            // Rename/change subject-period-room, or delete the class: not rebuilt into this
            // workspace (see README.md point 4), so this links out to the existing editor.
            <button
              type="button"
              onClick={() => onNavigateView('CLASS_INFO')}
              className="text-sm font-medium text-gray-500 hover:text-black underline underline-offset-2"
            >
              Class settings
            </button>
          )}
        </div>
        <nav className="flex gap-1 rounded-full bg-gray-100 p-1" aria-label="Class workspace sections">
          {([
            { id: 'roster' as const, label: 'Roster' },
            { id: 'performance' as const, label: 'Performance' },
          ]).map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSection(s.id)}
              aria-current={section === s.id ? 'page' : undefined}
              className={`px-4 py-1.5 rounded-full text-sm font-medium transition-colors ${
                section === s.id ? 'bg-white shadow-sm text-black' : 'text-gray-600 hover:text-black'
              }`}
            >
              {s.label}
            </button>
          ))}
        </nav>
      </div>

      {/* Student picker: opens the combined profile (check-in signals, practice misses, and
          standalone practice-game results) for one student. Shown above both sections since
          either is a reasonable jumping-off point. */}
      <div className="bg-white border border-gray-100 rounded-2xl shadow-sm p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-gray-700">Open a student's profile</h3>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={studentSearch}
              onChange={(e) => setStudentSearch(e.target.value)}
              placeholder="Search students..."
              className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-sm text-gray-700"
            />
            <button
              type="button"
              onClick={() => setStudentsRefreshKey((v) => v + 1)}
              className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-sm text-gray-700 hover:bg-gray-50"
              title="Refresh the student list (e.g. after adding or removing someone)"
            >
              Refresh
            </button>
          </div>
        </div>
        {studentsError ? (
          <p className="text-sm text-red-600">{studentsError}</p>
        ) : filteredStudents.length === 0 ? (
          <p className="text-sm text-gray-400 italic">No students enrolled yet.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {filteredStudents.map((s) => (
              <button
                key={s.studentId}
                type="button"
                onClick={() => setSelectedStudentId(s.studentId)}
                className="px-3 py-1.5 rounded-full border border-gray-200 bg-gray-50 text-sm font-medium text-gray-800 hover:bg-gray-100"
              >
                {s.firstName} {s.lastName}
              </button>
            ))}
          </div>
        )}
      </div>

      {section === 'roster' && (
        // Add/remove/create students; already a full roster manager (AddStudentToClassCard is
        // nested inside it). Adding or removing here goes stale in the picker above until
        // "Refresh" is pressed, since this card manages its own fetch/refresh internally.
        <StudentPasswordsCard classId={classId} />
      )}

      {section === 'performance' && (
        <div className="space-y-10">
          {/* Class completion + per-check-in practice performance. */}
          <TeacherGrades classId={classId} teacherId={teacherId} />
          {/* Check-in results (learning signals) across the class and per student. */}
          <TeacherMetrics classId={classId} />
        </div>
      )}
    </div>
  );
};

export default ClassWorkspace;

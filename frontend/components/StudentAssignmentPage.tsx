import React, { useEffect, useMemo, useState } from 'react';
import Logo from './Logo';
import { fetchStudentAssignment, StudentAssignmentError, type StudentAssignmentPayload } from '../services/api';
import { isCheckinAssignment } from '../services/checkinApi';
import StudentCalendar from './agents/StudentCalendar';
import StudentGames from './agents/StudentGames';
import CheckinFlow from './student/checkin/CheckinFlow';

const STUDENT_SESSION_KEY = 'lyrning_student_session';

type StudentSession = {
  token: string;
  userId: number;
  firstName?: string;
  lastName?: string;
};

interface StudentAssignmentPageProps {
  classId: number;
  assignmentId: number;
}

const Frame: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="min-h-screen bg-gray-50 px-4 py-8">
    <div className="sticky top-0 z-40 bg-gray-50 py-2 mb-4">
      <div className="max-w-6xl mx-auto bg-white border border-gray-200 rounded-2xl px-4 sm:px-6 lg:px-8 py-2">
        <div className="py-2"><Logo size="sm" /></div>
      </div>
    </div>
    {children}
  </div>
);

/**
 * A student's assignment link. Every assignment is a unit check-in now (practice games, then the
 * check-in with the tutor). Old graded-assignment links, and links to deleted assignments, show
 * "This assignment is no longer available."
 */
const StudentAssignmentPage: React.FC<StudentAssignmentPageProps> = ({ classId, assignmentId }) => {
  const [payload, setPayload] = useState<StudentAssignmentPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [gone, setGone] = useState(false);

  const session = useMemo(() => {
    try {
      const raw = window.localStorage.getItem(STUDENT_SESSION_KEY);
      if (!raw) return null;
      return JSON.parse(raw) as StudentSession;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    if (!session?.token) {
      window.location.href = `/student/login?class=${classId}&assignment=${assignmentId}`;
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError('');
    setGone(false);
    fetchStudentAssignment(classId, assignmentId, session.token)
      .then((data) => { if (!cancelled) setPayload(data); })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof StudentAssignmentError && err.status === 404) setGone(true);
        else setError(err instanceof Error ? err.message : 'Failed to load assignment');
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [assignmentId, classId, session?.token]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
        <p className="text-gray-600">Loading assignment...</p>
      </div>
    );
  }

  if (error) {
    return (
      <Frame>
        <div className="max-w-lg mx-auto bg-white border border-gray-200 rounded-2xl p-6 text-center">
          <h1 className="text-xl font-bold text-gray-900 mb-2">Unable to open assignment</h1>
          <p className="text-gray-600">{error}</p>
        </div>
      </Frame>
    );
  }

  // A 404, or an old graded assignment: there's nothing to open any more.
  if (gone || !payload || !isCheckinAssignment(payload.assignment)) {
    return (
      <Frame>
        <div className="max-w-lg mx-auto bg-white border border-gray-200 rounded-2xl p-6 text-center">
          <h1 className="text-xl font-bold text-gray-900 mb-2">This assignment is no longer available.</h1>
          <p className="text-gray-600">Ask your teacher for the link to the current check-in.</p>
        </div>
      </Frame>
    );
  }

  return (
    <Frame>
      <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-[2fr_1fr] gap-6">
        <main className="min-w-0">
          <CheckinFlow
            assignment={payload.assignment}
            token={session?.token ?? ''}
            loginHref={`/student/login?class=${classId}&assignment=${assignmentId}`}
          />
          {/* Extra practice games the teacher published on their own (Study games tab). */}
          <div className="mt-6 bg-gray-50 border border-gray-200 rounded-2xl p-6">
            <StudentGames classId={classId} token={session?.token ?? ''} />
          </div>
        </main>
        <aside className="min-w-0 h-fit">
          <StudentCalendar classId={classId} token={session?.token ?? ''} />
        </aside>
      </div>
    </Frame>
  );
};

export default StudentAssignmentPage;

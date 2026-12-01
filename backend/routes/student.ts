import express from 'express';
import { query } from '../db/connection.js';
import { requireStudentAuth, type StudentAuthedRequest } from '../auth/studentToken.js';

const router = express.Router();

function isPastDue(dueDateRaw: string | null | undefined): boolean {
  if (!dueDateRaw) return false;
  const due = new Date(dueDateRaw);
  if (Number.isNaN(due.getTime())) return false;
  return Date.now() > due.getTime();
}

type CheckinRow = {
  assignment_id: number;
  class_id: number;
  assignment_name: string;
  description: string | null;
  max_points: number;
  due_date: string | null;
  mode: string | null;
  unit: string | null;
  lesson_date: string | null;
  tutor_mode: string | null;
  mastery_threshold: number | null;
};

/**
 * Check-ins (flipped classroom) are the only kind of assignment. Old graded assignments
 * (mode = 'graded') answer 404. Past-due check-ins stay open so students can review them.
 */
async function ensureStudentCanAccess(studentId: number, classId: number, assignmentId: number) {
  const assignmentRes = await query(
    `SELECT assignment_id, class_id, assignment_name, description, max_points, due_date,
            mode, unit, lesson_date, tutor_mode, mastery_threshold
     FROM assignments
     WHERE assignment_id = $1 AND class_id = $2`,
    [assignmentId, classId]
  );

  if (assignmentRes.rows.length === 0) {
    return { ok: false as const, status: 404, error: 'Assignment not found' };
  }
  if (assignmentRes.rows[0]?.mode !== 'checkin') {
    return { ok: false as const, status: 404, error: 'This assignment is no longer available.' };
  }

  const enrollmentRes = await query(
    `SELECT 1
     FROM student_classes
     WHERE student_id = $1 AND class_id = $2 AND LOWER(TRIM(status)) = 'active'`,
    [studentId, classId]
  );

  if (enrollmentRes.rows.length === 0) {
    return { ok: false as const, status: 403, error: 'You are not enrolled in this class' };
  }

  return { ok: true as const, assignment: assignmentRes.rows[0] as CheckinRow };
}

router.get('/assignments/:classId/:assignmentId', requireStudentAuth, async (req: StudentAuthedRequest, res) => {
  try {
    const studentId = req.studentAuth?.studentId;
    const classId = Number(req.params.classId);
    const assignmentId = Number(req.params.assignmentId);

    if (!studentId || !Number.isFinite(classId) || !Number.isFinite(assignmentId)) {
      return res.status(400).json({ success: false, error: 'Invalid class or assignment id' });
    }

    const access = await ensureStudentCanAccess(studentId, classId, assignmentId);
    if (!access.ok) {
      return res.status(access.status).json({ success: false, error: access.error });
    }

    // Check-ins load their games and questions from the agents service
    // (/agents/games/practice, /agents/tutor/checkin), so only the assignment details go here.
    const a = access.assignment;
    return res.json({
      success: true,
      assignment: {
        assignmentId: a.assignment_id,
        classId: a.class_id,
        assignmentName: a.assignment_name,
        description: a.description,
        maxPoints: a.max_points,
        dueDate: a.due_date,
        mode: 'checkin',
        unit: a.unit,
        lessonDate: a.lesson_date,
        tutorMode: a.tutor_mode,
        masteryThreshold: a.mastery_threshold,
        pastDue: isPastDue(a.due_date),
      },
      questions: [],
    });
  } catch (error) {
    console.error('Student assignment payload error:', error);
    return res.status(500).json({ success: false, error: 'Failed to load assignment' });
  }
});

export default router;

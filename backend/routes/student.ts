import express from 'express';
import { db, query } from '../db/connection.js';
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

// Study games are formative practice. Flashcards record self-assessments; scored
// games are checked here. The student identity always comes from the verified token.
router.get('/games/:classId', requireStudentAuth, async (req: StudentAuthedRequest, res) => {
  try {
    const studentId = req.studentAuth?.studentId;
    const classId = Number(req.params.classId);
    if (!studentId || !Number.isFinite(classId)) return res.status(400).json({ success: false, error: 'Invalid class id' });
    const enrolled = await query('SELECT 1 FROM student_classes WHERE student_id = $1 AND class_id = $2', [studentId, classId]);
    if (!enrolled.rows.length) return res.status(403).json({ success: false, error: 'You are not enrolled in this class' });
    const result = await query(
      `SELECT activity_id, assignment_id, unit, kind, title, items_json
       FROM study_activities WHERE class_id = $1 AND package_id IS NULL AND status = 'published' ORDER BY created_at DESC`, [classId]
    );
    return res.json({ success: true, activities: result.rows.map((row) => ({
      activityId: Number(row.activity_id), assignmentId: row.assignment_id == null ? null : Number(row.assignment_id),
      unit: row.unit, kind: row.kind, title: row.title, items: JSON.parse(String(row.items_json)),
    })) });
  } catch (error) {
    console.error('Student games load error:', error);
    return res.status(500).json({ success: false, error: 'Failed to load study games' });
  }
});

router.post('/games/:classId/:activityId/responses', requireStudentAuth, async (req: StudentAuthedRequest, res) => {
  try {
    const studentId = req.studentAuth?.studentId;
    const classId = Number(req.params.classId);
    const activityId = Number(req.params.activityId);
    const ratings = (req.body as { ratings?: unknown })?.ratings;
    if (!studentId || !Number.isInteger(classId) || !Number.isInteger(activityId) || !Array.isArray(ratings) || !ratings.length || ratings.length > 100) {
      return res.status(400).json({ success: false, error: 'Invalid activity ratings' });
    }
    const enrolled = await query('SELECT 1 FROM student_classes WHERE student_id = $1 AND class_id = $2', [studentId, classId]);
    if (!enrolled.rows.length) return res.status(403).json({ success: false, error: 'You are not enrolled in this class' });
    const found = await query(
      "SELECT kind, items_json FROM study_activities WHERE activity_id = $1 AND class_id = $2 AND package_id IS NULL AND status = 'published'", [activityId, classId]
    );
    if (!found.rows.length) return res.status(404).json({ success: false, error: 'Published activity not found' });
    const items = JSON.parse(String(found.rows[0].items_json)) as Array<{ back: string }>;
    const kind = String(found.rows[0].kind);
    if (!['flashcards', 'matching', 'fill_in'].includes(kind)) {
      return res.status(400).json({ success: false, error: 'Unsupported game kind' });
    }
    const normalize = (value: string) => value.trim().toLowerCase().replace(/[.!?]+$/, '').trim();
    const normalized: Array<{ itemIndex: number; known: number }> = [];
    for (const raw of ratings) {
      const rating = raw as { itemIndex?: unknown; known?: unknown; answer?: unknown };
      if (!Number.isInteger(rating?.itemIndex) || Number(rating.itemIndex) < 0 || Number(rating.itemIndex) >= items.length) {
        return res.status(400).json({ success: false, error: 'Each response needs a valid itemIndex' });
      }
      const itemIndex = Number(rating.itemIndex);
      if (normalized.some((item) => item.itemIndex === itemIndex)) {
        return res.status(400).json({ success: false, error: 'Duplicate itemIndex in response batch' });
      }
      if (kind === 'flashcards') {
        if (typeof rating.known !== 'boolean') return res.status(400).json({ success: false, error: 'Flashcards need a boolean known value' });
        normalized.push({ itemIndex, known: rating.known ? 1 : 0 });
      } else {
        if (typeof rating.answer !== 'string' || !rating.answer.trim() || rating.answer.length > 500) {
          return res.status(400).json({ success: false, error: 'Scored games need an answer of 1 to 500 characters' });
        }
        const correct = kind === 'matching' ? rating.answer === items[itemIndex].back
          : normalize(rating.answer) === normalize(items[itemIndex].back);
        normalized.push({ itemIndex, known: correct ? 1 : 0 });
      }
    }
    const save = db.prepare(
        `INSERT INTO study_activity_responses (activity_id, student_id, item_index, is_correct)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(activity_id, student_id, item_index) DO UPDATE SET
           is_correct = excluded.is_correct, answered_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`
    );
    db.transaction(() => {
      for (const rating of normalized) save.run(activityId, studentId, rating.itemIndex, rating.known);
    })();
    return res.json({ success: true, ratingsRecorded: normalized.length,
      results: normalized.map((rating) => ({ itemIndex: rating.itemIndex, correct: Boolean(rating.known) })) });
  } catch (error) {
    console.error('Student game rating error:', error);
    return res.status(500).json({ success: false, error: 'Failed to record study ratings' });
  }
});

export default router;

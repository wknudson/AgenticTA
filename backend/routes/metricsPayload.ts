/**
 * Payload builders shared by the teacher (classes.ts) and admin (admin.ts) grades and metrics
 * endpoints. Unit check-ins (assignments.mode = 'checkin') are the only kind of assignment, so
 * both only ever report check-in work. Learning signals replace the old AI Dependency score
 * (docs/flipped-classroom-plan.md section 6).
 */
import { query } from '../db/connection.js';

/** One week of learning signals. Every value is 0-100, or null when the week has no data for it. */
export interface WeeklySignals {
  /** first-try accuracy on check-ins (kept for API compatibility; same as firstTryAccuracy) */
  accuracy: number | null;
  understanding: number | null;
  /** practice mastery: share of game items mastered */
  practice: number | null;
  firstTryAccuracy: number | null;
  /** share of missed check-in questions the student fixed with the tutor */
  fixedWithHelp: number | null;
}

const num = (v: unknown): number | null => (v == null || v === '' ? null : Number(v));

/** Shapes one weekly `student_metrics` row (or a class/global average of them). Reads the raw
 *  column names (understanding_score, practice_score, first_try_accuracy, fixed_with_help). */
export function weeklySignals(row: Record<string, unknown> | null | undefined): WeeklySignals {
  const firstTry = num(row?.first_try_accuracy);
  return {
    accuracy: firstTry,
    understanding: num(row?.understanding_score),
    practice: num(row?.practice_score),
    firstTryAccuracy: firstTry,
    fixedWithHelp: num(row?.fixed_with_help),
  };
}

/**
 * SQL condition on `student_metrics sm`: the week has check-in work. A week rolled up from old
 * graded assignments alone has no practice or first-try data, so it is left out.
 */
export const CHECKIN_WEEK_SQL = '(sm.first_try_accuracy IS NOT NULL OR sm.practice_score IS NOT NULL)';

const avg = (values: Array<number | null>) => {
  const nums = values.filter((v): v is number => v != null);
  if (nums.length === 0) return null;
  return nums.reduce((sum, v) => sum + v, 0) / nums.length;
};

/** Every check-in in a class with each active student's completion grade and learning signals. */
export async function classGradesPayload(classId: number) {
  const assignmentsResult = await query(
    `SELECT assignment_id, assignment_name, description, max_points, due_date, unit
     FROM assignments
     WHERE class_id = $1 AND mode = 'checkin'
     ORDER BY due_date ASC NULLS LAST`,
    [classId]
  );

  const studentsResult = await query(
    `SELECT s.student_id, s.first_name, s.last_name
     FROM student_classes sc
     JOIN students s ON s.student_id = sc.student_id
     WHERE sc.class_id = $1 AND LOWER(TRIM(sc.status)) = 'active'
     ORDER BY s.last_name ASC, s.first_name ASC`,
    [classId]
  );

  const gradesResult = await query(
    `SELECT sg.student_id, sg.assignment_id, sg.points_earned, sg.percentage,
            sg.letter_grade, sg.submission_date, sg.understanding_score,
            sg.practice_mastery, sg.first_try_accuracy, sg.fixed_with_help
     FROM student_grades sg
     JOIN assignments a ON a.assignment_id = sg.assignment_id
     WHERE a.class_id = $1 AND a.mode = 'checkin'`,
    [classId]
  );

  const gradeMap = new Map<number, Map<number, any>>();
  for (const g of gradesResult.rows as any[]) {
    if (!gradeMap.has(g.assignment_id)) gradeMap.set(g.assignment_id, new Map());
    gradeMap.get(g.assignment_id)!.set(g.student_id, g);
  }

  const students = (studentsResult.rows as any[]).map((s) => ({
    studentId: s.student_id,
    firstName: s.first_name,
    lastName: s.last_name,
  }));

  return (assignmentsResult.rows as any[]).map((a) => {
    const assignGrades = gradeMap.get(a.assignment_id);
    const studentGrades = students.map((s) => {
      const grade = assignGrades?.get(s.studentId);
      return {
        studentId: s.studentId,
        firstName: s.firstName,
        lastName: s.lastName,
        // A check-in grade row exists once the student answers their first question.
        submitted: !!grade,
        pointsEarned: grade?.points_earned ?? null,
        percentage: grade?.percentage ?? null,
        letterGrade: grade?.letter_grade ?? null,
        submissionDate: grade?.submission_date ?? null,
        understandingScore: grade?.understanding_score ?? null,
        practiceMastery: grade?.practice_mastery ?? null,
        firstTryAccuracy: grade?.first_try_accuracy ?? null,
        fixedWithHelp: grade?.fixed_with_help ?? null,
      };
    });
    const started = studentGrades.filter((s) => s.submitted);
    return {
      assignmentId: a.assignment_id,
      assignmentName: a.assignment_name,
      description: a.description,
      type: null,
      mode: 'checkin' as const,
      unit: a.unit ?? null,
      maxPoints: a.max_points,
      dueDate: a.due_date,
      averages: {
        /** average completion */
        accuracy: avg(started.map((s) => s.percentage)),
        understanding: avg(started.map((s) => s.understandingScore)),
        practiceMastery: avg(started.map((s) => s.practiceMastery)),
        firstTryAccuracy: avg(started.map((s) => s.firstTryAccuracy)),
        fixedWithHelp: avg(started.map((s) => s.fixedWithHelp)),
      },
      students: studentGrades,
    };
  });
}

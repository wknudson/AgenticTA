import express from 'express';
import { query } from '../db/connection.js';
import { requireTeacherAuth, type TeacherAuthedRequest } from '../auth/teacherToken.js';

const router = express.Router();

router.get('/classes/:classId/games/:activityId/insights', requireTeacherAuth, async (req: TeacherAuthedRequest, res) => {
  try {
    const teacherId = req.teacherAuth?.teacherId;
    const classId = Number(req.params.classId);
    const activityId = Number(req.params.activityId);
    if (!teacherId || !Number.isInteger(classId) || !Number.isInteger(activityId)) {
      return res.status(400).json({ success: false, error: 'Invalid class or activity id' });
    }
    const activity = await query(
      `SELECT a.items_json FROM study_activities a
       JOIN classes c ON c.class_id = a.class_id
       WHERE a.activity_id = $1 AND a.class_id = $2 AND c.teacher_id = $3`,
      [activityId, classId, teacherId]
    );
    if (!activity.rows.length) return res.status(404).json({ success: false, error: 'Activity not found for your class' });
    const aggregates = await query(
      `SELECT item_index, COUNT(*) AS responses, SUM(is_correct) AS know_it
       FROM study_activity_responses WHERE activity_id = $1 GROUP BY item_index ORDER BY item_index`,
      [activityId]
    );
    const items = JSON.parse(String(activity.rows[0].items_json)) as Array<{ front: string; back: string }>;
    const byIndex = new Map<number, { responses: number; know_it: number }>(aggregates.rows.map((row) => [
      Number(row.item_index), { responses: Number(row.responses), know_it: Number(row.know_it) },
    ]));
    return res.json({ success: true, items: items.map((item, index) => {
      const stats = byIndex.get(index) ?? { responses: 0, know_it: 0 };
      return { itemIndex: index, prompt: item.front, responses: stats.responses, knowIt: stats.know_it,
        practiceAgain: stats.responses - stats.know_it };
    }) });
  } catch (error) {
    console.error('Teacher game insights error:', error);
    return res.status(500).json({ success: false, error: 'Failed to load game insights' });
  }
});

export default router;

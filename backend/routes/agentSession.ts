import express from 'express';
import { query } from '../db/connection.js';
import { verifyTeacherToken } from '../auth/teacherToken.js';
import { verifyStudentToken } from '../auth/studentToken.js';
import { verifyAdminToken } from '../auth/adminToken.js';

const router = express.Router();
// The Python service uses this to validate the same signed sessions as Express.
// No keys or personal details are returned. Resource authorization happens in Python.
router.post('/agent-session', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const match = /^Bearer (\S+)$/i.exec(req.headers.authorization || '');
  if (!match) return res.status(401).json({ error: 'Missing session token' });
  const checks = [
    { role: 'teacher', table: 'teachers', column: 'teacher_id', verify: (t: string) => verifyTeacherToken(t).teacherId },
    { role: 'student', table: 'students', column: 'student_id', verify: (t: string) => verifyStudentToken(t).studentId },
    { role: 'admin', table: 'admins', column: 'admin_id', verify: (t: string) => verifyAdminToken(t).adminId },
  ];
  for (const check of checks) {
    let userId: number;
    try { userId = check.verify(match[1]); } catch { continue; }
    try {
      const found = await query(`SELECT 1 FROM ${check.table} WHERE ${check.column} = $1`, [userId]);
      if (!found.rows.length) break;
      return res.json({ role: check.role, user_id: userId });
    } catch {
      return res.status(503).json({ error: 'Session verification unavailable' });
    }
  }
  return res.status(401).json({ error: 'Invalid or expired session' });
});

export default router;

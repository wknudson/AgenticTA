import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { sessionSecret } from './sessionSecret.js';

// Local sessions expire on restart when no persistent secret is configured.
const TEACHER_JWT_SECRET = sessionSecret('TEACHER');
const TEACHER_JWT_EXPIRES_IN =
  (process.env.TEACHER_JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'] | undefined) || '12h';

export interface TeacherTokenPayload { role: 'teacher'; teacherId: number }
export interface TeacherAuthedRequest extends Request { teacherAuth?: TeacherTokenPayload }

export function verifyTeacherToken(token: string): TeacherTokenPayload {
  const decoded = jwt.verify(token, TEACHER_JWT_SECRET, { algorithms: ['HS256'] }) as TeacherTokenPayload;
  if (decoded?.role !== 'teacher' || !Number.isInteger(decoded.teacherId) || decoded.teacherId <= 0) throw new Error('Invalid teacher token');
  return { role: 'teacher', teacherId: decoded.teacherId };
}

export function issueTeacherToken(teacherId: number): string {
  return jwt.sign({ role: 'teacher', teacherId } satisfies TeacherTokenPayload, TEACHER_JWT_SECRET, {
    expiresIn: TEACHER_JWT_EXPIRES_IN,
  });
}

export function requireTeacherAuth(req: TeacherAuthedRequest, res: Response, next: NextFunction): void {
  const auth = req.headers.authorization;
  const [scheme, token] = typeof auth === 'string' ? auth.split(' ') : [];
  if (scheme?.toLowerCase() !== 'bearer' || !token) {
    res.status(401).json({ success: false, error: 'Missing teacher auth token' });
    return;
  }
  try {
    const decoded = verifyTeacherToken(token);
    if (decoded?.role !== 'teacher' || !Number.isInteger(decoded.teacherId) || decoded.teacherId <= 0) {
      res.status(401).json({ success: false, error: 'Invalid teacher auth token' });
      return;
    }
    req.teacherAuth = { role: 'teacher', teacherId: Number(decoded.teacherId) };
    next();
  } catch {
    res.status(401).json({ success: false, error: 'Invalid or expired teacher auth token' });
  }
}

import { randomBytes } from 'node:crypto';

export function sessionSecret(role: 'TEACHER' | 'STUDENT' | 'ADMIN'): string {
  const configured = process.env[`${role}_JWT_SECRET`] || process.env.JWT_SECRET;
  if (!configured && process.env.NODE_ENV === 'production') {
    throw new Error(`Set ${role}_JWT_SECRET or JWT_SECRET before starting in production.`);
  }
  return configured || randomBytes(32).toString('hex');
}

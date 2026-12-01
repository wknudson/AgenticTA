import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import express from 'express';
import { spawn, type ChildProcess } from 'node:child_process';

// Isolate all tests from the developer database and provider credentials.
process.env.SQLITE_DB_PATH = path.join(mkdtempSync(path.join(tmpdir(), 'agenticta-games-')), 'test.sqlite');
process.env.TEACHER_JWT_SECRET = 'test-teacher-secret';
process.env.STUDENT_JWT_SECRET = 'test-student-secret';
process.env.ADMIN_JWT_SECRET = 'test-admin-secret';
process.env.OPENAI_API_KEY = '';
let db: typeof import('../db/connection.js').db;
let issueStudentToken: typeof import('../auth/studentToken.js').issueStudentToken;
let issueTeacherToken: typeof import('../auth/teacherToken.js').issueTeacherToken;
let server: Server;
let base: string;
const ids: Record<string, number> = {};
let student: string;
let teacher: string;
let python: ChildProcess | undefined;

before(async () => {
  ({ db } = await import('../db/connection.js'));
  ({ issueStudentToken } = await import('../auth/studentToken.js'));
  ({ issueTeacherToken } = await import('../auth/teacherToken.js'));
  const studentRouter = (await import('../routes/student.js')).default;
  const teacherRouter = (await import('../routes/teacher.js')).default;
  const agentSessionRouter = (await import('../routes/agentSession.js')).default;
  student = issueStudentToken(1);
  teacher = issueTeacherToken(1);
  for (const file of ['backend/db/schema.sql', 'backend/db/seed.sql', 'agents/app/agents/games/schema.sql']) {
    db.exec(readFileSync(file, 'utf8'));
  }
  const insert = db.prepare('INSERT INTO study_activities (class_id, kind, title, items_json, status) VALUES (?, ?, ?, ?, ?)');
  for (const kind of ['flashcards', 'matching', 'fill_in']) {
    ids[kind] = Number(insert.run(1, kind, kind, JSON.stringify([
      { front: 'DNA is in the ___', back: 'nucleus' }, { front: '___ build proteins', back: 'Ribosomes' },
    ]), 'published').lastInsertRowid);
  }
  ids.draft = Number(insert.run(1, 'flashcards', 'Draft', '[]', 'draft').lastInsertRowid);
  const app = express();
  app.use(express.json());
  app.use('/api/student', studentRouter);
  app.use('/api/teacher', teacherRouter);
  app.use('/api/auth', agentSessionRouter);
  await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  const address = server.address();
  assert(address && typeof address !== 'string');
  base = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  if (python && python.exitCode === null && !python.killed) python.kill();
  if (server) await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  db?.close();
});

async function request(url: string, token?: string, body?: unknown) {
  return fetch(`${base}${url}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const responses = (kind: string) => `/api/student/games/1/${ids[kind]}/responses`;

test('student list requires authentication, enrollment, and publication', async () => {
  assert.equal((await request('/api/student/games/1')).status, 401);
  assert.equal((await request('/api/student/games/1', teacher)).status, 401);
  assert.equal((await request('/api/student/games/1', issueStudentToken(8))).status, 403);
  const response = await request('/api/student/games/1', student);
  assert.equal(response.status, 200);
  const body = await response.json() as { activities: Array<{ activityId: number }> };
  assert.deepEqual(body.activities.map((a) => a.activityId).sort(),
    [ids.flashcards, ids.matching, ids.fill_in].sort());
});

test('flashcard ratings save once and update on replay', async () => {
  for (const known of [false, true]) {
    assert.equal((await request(responses('flashcards'), student, { ratings: [{ itemIndex: 0, known }] })).status, 200);
  }
  const rows = db.prepare('SELECT student_id, is_correct FROM study_activity_responses WHERE activity_id = ?').all(ids.flashcards);
  assert.deepEqual(rows, [{ student_id: 1, is_correct: 1 }]);
});

test('scored games reject client-only correctness and grade submitted answers', async () => {
  for (const kind of ['matching', 'fill_in']) {
    assert.equal((await request(responses(kind), student, { ratings: [{ itemIndex: 0, known: true }] })).status, 400);
    const wrong = await request(responses(kind), student, { ratings: [{ itemIndex: 0, answer: 'wrong', known: true }] });
    assert.equal(wrong.status, 200);
    assert.equal((await wrong.json() as { results: Array<{ correct: boolean }> }).results[0].correct, false);
    const correct = await request(responses(kind), student, { ratings: [{ itemIndex: 0, answer: kind === 'fill_in' ? ' NUCLEUS! ' : 'nucleus' }] });
    assert.equal((await correct.json() as { results: Array<{ correct: boolean }> }).results[0].correct, true);
  }
});

test('invalid batches do not partially write', async () => {
  const invalid = [[], [null], [{ itemIndex: -1, known: true }], [{ itemIndex: 99, known: true }],
    [{ itemIndex: 1, known: true }, { itemIndex: 2, known: true }],
    [{ itemIndex: 1, known: true }, { itemIndex: 1, known: false }]];
  for (const ratings of invalid) assert.equal((await request(responses('flashcards'), student, { ratings })).status, 400);
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM study_activity_responses WHERE item_index = 1').get() as { n: number }).n, 0);
});

test('responses cannot target drafts, another class, or another enrollment', async () => {
  const body = { ratings: [{ itemIndex: 0, known: true }] };
  assert.equal((await request(responses('draft'), student, body)).status, 404);
  assert.equal((await request(`/api/student/games/2/${ids.flashcards}/responses`, student, body)).status, 404);
  assert.equal((await request(responses('flashcards'), issueStudentToken(8), body)).status, 403);
});

test('teacher insights enforce ownership and return only aggregates', async () => {
  const url = `/api/teacher/classes/1/games/${ids.flashcards}/insights`;
  assert.equal((await request(url)).status, 401);
  assert.equal((await request(url, student)).status, 401);
  assert.equal((await request(url, `${teacher}tampered`)).status, 401);
  assert.equal((await request(url, issueTeacherToken(2))).status, 404);
  const response = await request(url, teacher);
  assert.equal(response.status, 200);
  const body = await response.json() as { items: unknown[] };
  assert.deepEqual(body.items[0], { itemIndex: 0, prompt: 'DNA is in the ___', responses: 1, knowIt: 1, practiceAgain: 0 });
  assert.equal(JSON.stringify(body).includes('student'), false);
});

test('session introspection verifies signatures, roles, and existing users', async () => {
  assert.equal((await request('/api/auth/agent-session', undefined, {})).status, 401);
  assert.equal((await request('/api/auth/agent-session', `${teacher}broken`, {})).status, 401);
  assert.equal((await request('/api/auth/agent-session', issueTeacherToken(9999), {})).status, 401);
  const response = await request('/api/auth/agent-session', teacher, {});
  assert.deepEqual(await response.json(), { role: 'teacher', user_id: 1 });
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('Express and Python complete the authenticated publish, play, and insight flow', { timeout: 90000 }, async () => {
  const executable = path.resolve(process.platform === 'win32' ? 'agents/.venv/Scripts/python.exe' : 'agents/.venv/bin/python');
  python = spawn(executable, ['-B', '-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', '0'], {
    cwd: path.resolve('agents'), windowsHide: true,
    env: { ...process.env, AGENTICTA_AUTH_URL: base, LANGSMITH_TRACING: 'false',
      STUDENT_JWT_SECRET: 'python-does-not-verify-express-tokens-locally',
      AGENTICTA_AGENT_ENV_DIR: path.join(path.dirname(process.env.SQLITE_DB_PATH!), 'empty-agent-env'),
      OPENAI_API_KEY: '', ANTHROPIC_API_KEY: '', GOOGLE_API_KEY: '',
      AGENTICTA_EMBEDDINGS: 'fake', AGENTICTA_AI_QUEUE_WORKER: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const agentBase = await new Promise<string>((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => { python?.kill(); reject(new Error(`Python startup timed out: ${output.slice(-1800)}`)); }, 60000);
    const collect = (data: Buffer) => {
      output += data.toString();
      const match = /Uvicorn running on (http:\/\/127\.0\.0\.1:\d+)/.exec(output);
      if (match) { clearTimeout(timer); resolve(match[1]); }
    };
    python!.stdout!.on('data', collect); python!.stderr!.on('data', collect);
    python!.once('error', (err) => { clearTimeout(timer); reject(err); });
    python!.once('exit', (code) => { clearTimeout(timer); reject(new Error(`Python exited ${code}: ${output.slice(-1800)}`)); });
  });
  const agentRequest = (url: string, token?: string, body?: unknown) => fetch(`${agentBase}/agents${url}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  assert.equal((await agentRequest('/games/activities?class_id=1')).status, 401);
  assert.equal((await agentRequest('/games/activities?class_id=1', issueTeacherToken(2))).status, 403);
  assert.equal((await agentRequest('/games/demo?class_id=1', student, {})).status, 403);
  const creation = await agentRequest('/games/activities/offline', teacher, {
    class_id: 1, topic: 'Full flow concept', kind: 'matching', items: [
      { front: 'First test term', back: 'first answer', concept: 'Full flow concept' },
      { front: 'Second test term', back: 'second answer', concept: 'Full flow concept' },
    ],
  });
  assert.equal(creation.status, 200, await creation.text());
  const pending = await agentRequest('/approvals?class_id=1&agent=games', teacher);
  const approvals = await pending.json() as { approvals: Array<{ approval_id: number; action_args: { activity_id: number } }> };
  const approval = approvals.approvals[0];
  assert(approval);
  assert.equal((await agentRequest(`/approvals/${approval.approval_id}/decide`, issueTeacherToken(2), { type: 'approve', role: 'admin' })).status, 403);
  const published = await agentRequest(`/approvals/${approval.approval_id}/decide`, teacher, { type: 'approve' });
  assert.equal(published.status, 200, await published.text());
  for (const studentId of [1, 2, 3]) {
    const submitted = await request(`/api/student/games/1/${approval.action_args.activity_id}/responses`, issueStudentToken(studentId), {
      ratings: [{ itemIndex: 0, answer: 'wrong answer' }],
    });
    assert.equal(submitted.status, 200);
  }
  const signals = await agentRequest('/misconceptions/games/analyze?class_id=1', teacher, {});
  assert.equal(signals.status, 200);
  const result = await signals.json() as { signals: Array<{ topic: string; evidence_count: number }> };
  assert.equal(result.signals.find((signal) => signal.topic === 'Practice review: Full flow concept')?.evidence_count, 3);
  const insight = await request(`/api/teacher/classes/1/games/${approval.action_args.activity_id}/insights`, teacher);
  const stats = await insight.json() as { items: Array<{ responses: number; practiceAgain: number }> };
  assert.equal(stats.items[0].responses, 3);
  assert.equal(stats.items[0].practiceAgain, 3);
  assert.equal((await agentRequest('/scheduler/events?class_id=1&status=published', student)).status, 200);
  assert.equal((await agentRequest('/scheduler/events?class_id=1', student)).status, 403);
  assert.equal((await agentRequest('/scheduler/term?class_id=1', student)).status, 200);
  const checkinId = Number(db.prepare(
    "INSERT INTO assignments (class_id, assignment_name, type, max_points, mode, due_date) VALUES (1, 'Session integration check-in', 'Homework', 10, 'checkin', '2099-01-01')",
  ).run().lastInsertRowid);
  assert.equal((await agentRequest(`/games/practice/${checkinId}`, student)).status, 200);
  assert.equal((await agentRequest(`/tutor/checkin/${checkinId}`, student)).status, 200);
  assert.equal((await agentRequest(`/tutor/checkin/${checkinId}/settings`, student)).status, 403);
  assert.equal((await agentRequest(`/tutor/checkin/${checkinId}/settings`, teacher)).status, 200);
  assert.equal((await agentRequest(`/games/practice/${checkinId}`, issueStudentToken(8))).status, 403);
});

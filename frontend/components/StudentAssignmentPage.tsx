import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Logo from './Logo';
import {
  fetchStudentAssignment,
  submitStudentAssignment,
  type StudentAssignmentPayload,
} from '../services/api';
import { chatWithTutor } from '../services/aiService';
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

type AnswerState = {
  selectedOptionIds: number[];
  responseText: string;
};

interface StudentAssignmentPageProps {
  classId: number;
  assignmentId: number;
}

const StudentAssignmentPage: React.FC<StudentAssignmentPageProps> = ({ classId, assignmentId }) => {
  const [payload, setPayload] = useState<StudentAssignmentPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [answers, setAnswers] = useState<Record<number, AnswerState>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitMessage, setSubmitMessage] = useState('');
  const [questionResults, setQuestionResults] = useState<Record<number, number | null>>({});
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatMessages, setChatMessages] = useState<Array<{ role: 'user' | 'tutor'; content: string }>>([]);
  const chatScrollRef = React.useRef<HTMLDivElement | null>(null);
  const chatBottomRef = React.useRef<HTMLDivElement | null>(null);

  const session = useMemo(() => {
    try {
      const raw = window.localStorage.getItem(STUDENT_SESSION_KEY);
      if (!raw) return null;
      return JSON.parse(raw) as StudentSession;
    } catch {
      return null;
    }
  }, []);

  const loadAssignment = useCallback(async () => {
    if (!session?.token) {
      window.location.href = `/student/login?class=${classId}&assignment=${assignmentId}`;
      return;
    }

    setLoading(true);
    setError('');
    try {
      const data = await fetchStudentAssignment(classId, assignmentId, session.token);
      setPayload(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load assignment');
    } finally {
      setLoading(false);
    }
  }, [assignmentId, classId, session?.token]);

  useEffect(() => {
    loadAssignment();
  }, [loadAssignment]);

  useEffect(() => {
    if (!chatBottomRef.current) return;
    chatBottomRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [chatMessages, chatLoading]);

  const assignmentContext = useMemo(() => {
    if (!payload) return '';
    const parts: string[] = [];
    if (payload.assignment.pdfSummary) {
      parts.push(`Document Summary:\n${payload.assignment.pdfSummary}`);
    }
    if (payload.questions.length > 0) {
      const questionsText = payload.questions.map((q) => {
        // Short-answer questions arrive without options (Express never sends the model answer).
        const options = q.questionType === 'short_answer' ? [] : (q.options ?? []);
        const optionsStr = options.map((o) => `  - ${o.optionText}`).join('\n');
        return optionsStr ? `Q${q.sortOrder}: ${q.questionText}\n${optionsStr}` : `Q${q.sortOrder}: ${q.questionText}`;
      }).join('\n\n');
      parts.push(`Assignment Questions:\n${questionsText}`);
    }
    return parts.length > 0 ? parts.join('\n\n') : '';
  }, [payload]);

  const setSingleSelect = (questionId: number, optionId: number) => {
    setAnswers((prev) => ({
      ...prev,
      [questionId]: {
        selectedOptionIds: [optionId],
        responseText: prev[questionId]?.responseText ?? '',
      },
    }));
  };

  const toggleMultiSelect = (questionId: number, optionId: number) => {
    setAnswers((prev) => {
      const current = prev[questionId]?.selectedOptionIds ?? [];
      const has = current.includes(optionId);
      return {
        ...prev,
        [questionId]: {
          selectedOptionIds: has ? current.filter((id) => id !== optionId) : [...current, optionId],
          responseText: prev[questionId]?.responseText ?? '',
        },
      };
    });
  };

  const setShortAnswer = (questionId: number, text: string) => {
    setAnswers((prev) => ({
      ...prev,
      [questionId]: {
        selectedOptionIds: prev[questionId]?.selectedOptionIds ?? [],
        responseText: text,
      },
    }));
  };

  const handleSubmit = async () => {
    if (!payload || !session?.token) return;
    setSubmitMessage('');
    setSubmitting(true);
    try {
      const answerPayload = payload.questions.map((q) => {
        const a = answers[q.questionId] ?? { selectedOptionIds: [], responseText: '' };
        return {
          questionId: q.questionId,
          selectedOptionIds: a.selectedOptionIds,
          responseText: a.responseText,
        };
      });

      const result = await submitStudentAssignment(classId, assignmentId, session.token, answerPayload);
      const percent = result.grade.percentage != null ? `${result.grade.percentage}%` : 'Pending';
      const points = result.grade.pointsEarned != null ? `${result.grade.pointsEarned}` : 'Pending';
      const letter = result.grade.letterGrade ?? 'Pending';
      setSubmitMessage(`Submitted. Score: ${points} pts (${percent}, ${letter}).`);
      if (result.questionResults) {
        const resultsMap: Record<number, number | null> = {};
        for (const r of result.questionResults) {
          resultsMap[r.questionId] = r.isCorrect;
        }
        setQuestionResults(resultsMap);
      }
      await loadAssignment();
    } catch (err) {
      setSubmitMessage(err instanceof Error ? err.message : 'Submission failed');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
        <p className="text-gray-600">Loading assignment...</p>
      </div>
    );
  }

  if (error || !payload) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
        <div className="max-w-lg w-full bg-white border border-gray-200 rounded-2xl p-6 text-center">
          <h1 className="text-xl font-bold text-gray-900 mb-2">Unable to open assignment</h1>
          <p className="text-gray-600">{error || 'No assignment data returned.'}</p>
        </div>
      </div>
    );
  }

  // Flipped-classroom check-in: practice games, then the check-in with the tutor (agents service).
  if (isCheckinAssignment(payload.assignment)) {
    return (
      <div className="min-h-screen bg-gray-50 px-4 py-8">
        <div className="sticky top-0 z-40 bg-gray-50 py-2 mb-4">
          <div className="max-w-6xl mx-auto bg-white border border-gray-200 rounded-2xl px-4 sm:px-6 lg:px-8 py-2">
            <div className="py-2"><Logo size="sm" /></div>
          </div>
        </div>
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-[2fr_1fr] gap-6">
          <main className="min-w-0">
            <CheckinFlow
              assignment={payload.assignment}
              token={session?.token ?? ''}
              loginHref={`/student/login?class=${classId}&assignment=${assignmentId}`}
            />
          </main>
          <aside className="min-w-0 h-fit">
            <StudentCalendar classId={classId} token={session?.token ?? ''} />
          </aside>
        </div>
      </div>
    );
  }

  const assignment = payload.assignment;

  const handleSendTutorMessage = async () => {
    const msg = chatInput.trim();
    if (!msg || chatLoading) return;

    const startMs = Date.now();
    const MIN_TYPING_MS = 2000;
    const nextMessages = [...chatMessages, { role: 'user' as const, content: msg }];
    setChatMessages(nextMessages);
    setChatInput('');
    setChatLoading(true);
    try {
      const reply = await chatWithTutor(
        msg,
        nextMessages.map((m) => ({ role: m.role === 'tutor' ? 'assistant' : 'user', content: m.content })),
        assignment.aiInstructions || '',
        session?.userId,
        assignmentContext,
        assignmentId,
        (payload.submission.attemptsUsed ?? 0) + 1
      );
      const elapsed = Date.now() - startMs;
      if (elapsed < MIN_TYPING_MS) {
        await new Promise((resolve) => setTimeout(resolve, MIN_TYPING_MS - elapsed));
      }
      setChatMessages((prev) => [...prev, { role: 'tutor', content: reply }]);
    } catch {
      const elapsed = Date.now() - startMs;
      if (elapsed < MIN_TYPING_MS) {
        await new Promise((resolve) => setTimeout(resolve, MIN_TYPING_MS - elapsed));
      }
      setChatMessages((prev) => [...prev, { role: 'tutor', content: "I'm having trouble responding right now. Please try again." }]);
    } finally {
      setChatLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 px-4 py-8">
      <div className="sticky top-0 z-40 bg-gray-50 py-2 mb-4">
        <div className="max-w-6xl mx-auto bg-white border border-gray-200 rounded-2xl px-4 sm:px-6 lg:px-8 py-2">
          <div className="py-2"><Logo size="sm" /></div>
        </div>
      </div>
      <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-[2fr_1fr] gap-6">
        <div className="space-y-6">
          <StudentCalendar classId={classId} token={session?.token ?? ''} />
        <div className="bg-white border border-gray-200 rounded-2xl p-6">
          <h1 className="text-2xl font-bold text-gray-900">{assignment.assignmentName}</h1>
          {assignment.description && <p className="text-gray-700 mt-2">{assignment.description}</p>}
          <div className="mt-4 text-sm text-gray-600 space-y-1">
            <p>Max points: {assignment.maxPoints}</p>
            <p>
              Allowed submissions: {assignment.allowedSubmissions}
              {assignment.attemptScoringPolicyLabel ? ` -- ${assignment.attemptScoringPolicyLabel}` : ''}
            </p>
            <p>Attempts used: {payload.submission.attemptsUsed}</p>
            <p>Attempts remaining: {payload.submission.attemptsRemaining}</p>
          </div>
          {payload.grade && (
            <div className="mt-4 px-4 py-3 rounded-xl bg-gray-100 text-sm text-gray-800">
              Current score: {payload.grade.pointsEarned ?? 'Pending'} pts ({payload.grade.percentage ?? 'Pending'}%, {payload.grade.letterGrade ?? 'Pending'})
            </div>
          )}
        </div>

        <div className="bg-gray-50 border border-gray-200 rounded-2xl p-6">
          <StudentGames classId={classId} token={session?.token ?? ''} />
        </div>

        <div className="bg-white border border-gray-200 rounded-2xl p-6 space-y-6">
          {payload.questions.length === 0 ? (
            <p className="text-gray-600">No questions are available for this assignment yet.</p>
          ) : (
            payload.questions.map((q) => (
              <div key={q.questionId} className="border-b border-gray-100 pb-6 last:border-b-0 last:pb-0">
                <div className="flex items-start justify-between gap-3 mb-3">
                  <p className="font-semibold text-gray-900">
                    {q.sortOrder}. {q.questionText}
                    {q.questionType === 'select_all_that_apply' && (
                      <span className="ml-2 text-sm font-normal text-gray-500 italic">(Select all that apply)</span>
                    )}
                  </p>
                  {q.questionId in questionResults && (
                    questionResults[q.questionId] === 1 ? (
                      <span className="shrink-0 flex items-center gap-1 text-sm font-semibold text-green-600 bg-green-50 border border-green-200 rounded-lg px-2 py-0.5">
                        ✓ Correct
                      </span>
                    ) : questionResults[q.questionId] === 0 ? (
                      <span className="shrink-0 flex items-center gap-1 text-sm font-semibold text-red-600 bg-red-50 border border-red-200 rounded-lg px-2 py-0.5">
                        ✗ Incorrect
                      </span>
                    ) : null
                  )}
                </div>

                {q.questionType === 'short_answer' ? (
                  <textarea
                    value={answers[q.questionId]?.responseText ?? ''}
                    onChange={(e) => setShortAnswer(q.questionId, e.target.value)}
                    className="w-full min-h-24 p-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#ba3638]/30"
                    placeholder="Type your response"
                    disabled={!payload.submission.canSubmit || submitting}
                  />
                ) : q.questionType === 'select_all_that_apply' ? (
                  <div className="space-y-2">
                    {q.options.map((option) => {
                      const checked = (answers[q.questionId]?.selectedOptionIds ?? []).includes(option.optionId);
                      return (
                        <label key={option.optionId} className="flex items-center gap-2 text-gray-800">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleMultiSelect(q.questionId, option.optionId)}
                            disabled={!payload.submission.canSubmit || submitting}
                          />
                          <span>{option.optionText}</span>
                        </label>
                      );
                    })}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {q.options.map((option) => {
                      const checked = (answers[q.questionId]?.selectedOptionIds ?? []).includes(option.optionId);
                      return (
                        <label key={option.optionId} className="flex items-center gap-2 text-gray-800">
                          <input
                            type="radio"
                            name={`q-${q.questionId}`}
                            checked={checked}
                            onChange={() => setSingleSelect(q.questionId, option.optionId)}
                            disabled={!payload.submission.canSubmit || submitting}
                          />
                          <span>{option.optionText}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            ))
          )}

          <button
            type="button"
            onClick={handleSubmit}
            disabled={!payload.submission.canSubmit || submitting || payload.questions.length === 0}
            className="w-full py-3 rounded-xl font-semibold text-white disabled:opacity-50"
            style={{ backgroundColor: '#ba3638' }}
          >
            {submitting ? 'Submitting...' : 'Submit assignment'}
          </button>

          {submitMessage && (
            <p className="text-sm text-center font-medium" style={{ color: submitMessage.toLowerCase().includes('failed') ? '#ba3638' : '#1f2937' }}>
              {submitMessage}
            </p>
          )}

          {payload.grade && (
            <div className="mt-6 p-4 bg-green-50 border border-green-200 rounded-xl">
              <h3 className="font-bold text-green-800 mb-2">Your Grade</h3>
              <p className="text-green-700">
                Points: {payload.grade.pointsEarned ?? 'N/A'} / {payload.assignment.maxPoints} ({payload.grade.percentage ?? 'N/A'}%)
              </p>
              <p className="text-green-700">Letter Grade: {payload.grade.letterGrade ?? 'N/A'}</p>
              {payload.grade.understandingScore != null && (
                <p className="text-green-700">Understanding: {payload.grade.understandingScore}%</p>
              )}
              {payload.grade.engagementScore != null && (
                <p className="text-green-700">Engagement: {payload.grade.engagementScore}%</p>
              )}
            </div>
          )}

          {payload.submission.attempts && payload.submission.attempts.length > 0 && (
            <div className="mt-6 p-4 bg-white border border-gray-200 rounded-xl">
              <h3 className="font-bold text-gray-900 mb-2">Attempt Scores</h3>
              <div className="space-y-2">
                {payload.submission.attempts.map((attempt) => (
                  <div
                    key={attempt.attemptNumber}
                    className="rounded-lg border px-3 py-2 text-sm bg-gray-50 border-gray-200 text-gray-700"
                  >
                    <span className="font-medium">Attempt {attempt.attemptNumber}:</span>{' '}
                    {attempt.pointsEarned != null ? (
                      `${attempt.pointsEarned}/${payload.assignment.maxPoints} (${attempt.percentage ?? '--'}%, ${attempt.letterGrade ?? '--'})`
                    ) : (
                      'No score'
                    )}
                  </div>
                ))}
                {assignment.attemptScoringPolicy === 'average' && (
                  <p className="text-xs text-gray-500 mt-1">
                    Average mode: the kept score is the average across all attempts.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
        </div>

        <aside className="bg-white border border-gray-200 rounded-2xl p-4 lg:p-5 h-fit lg:sticky lg:top-4">
          <h2 className="text-lg font-bold text-gray-900">AI Tutor</h2>
          <p className="text-xs text-gray-600 mt-1">
            The tutor follows your teacher's assignment guidelines.
          </p>

          <div ref={chatScrollRef} className="mt-4 h-96 overflow-y-auto border border-gray-100 rounded-xl p-3 bg-gray-50 space-y-3">
            {chatMessages.length === 0 && (
              <p className="text-sm text-gray-500">Need help?</p>
            )}
            {chatMessages.map((m, idx) => (
              <div
                key={idx}
                className={`text-sm rounded-xl px-3 py-2 ${m.role === 'user' ? 'bg-[#ba3638]/10 text-gray-900 ml-6' : 'bg-white border border-gray-200 text-gray-800 mr-6'}`}
              >
                {m.content}
              </div>
            ))}
            {chatLoading && (
              <div className="text-xs text-gray-500 flex items-center gap-1">
                <span>Tutor is thinking</span>
                <span className="inline-flex gap-0.5">
                  <span className="animate-bounce [animation-delay:0ms]">.</span>
                  <span className="animate-bounce [animation-delay:120ms]">.</span>
                  <span className="animate-bounce [animation-delay:240ms]">.</span>
                </span>
              </div>
            )}
            <div ref={chatBottomRef} />
          </div>

          <div className="mt-3 flex gap-2">
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSendTutorMessage();
                }
              }}
              placeholder="Ask for help..."
              className="flex-1 px-3 py-2 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#ba3638]/30"
              disabled={chatLoading}
            />
            <button
              type="button"
              onClick={handleSendTutorMessage}
              disabled={chatLoading || !chatInput.trim()}
              className="px-4 py-2 rounded-xl text-white disabled:opacity-50"
              style={{ backgroundColor: '#ba3638' }}
            >
              Send
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
};

export default StudentAssignmentPage;

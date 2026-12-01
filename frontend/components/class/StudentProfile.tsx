/**
 * One student's profile within the Class workspace: check-in signals, per check-in practice
 * mastery and misses, and (the new part) standalone practice-game results. Everything here is a
 * plain fact read from stored data (completion %, mastery %, miss counts) -- never an
 * explanation of *why* a student is struggling. That narrative belongs to the Teaching
 * Improvements workspace (a different team is building it).
 *
 * TODO(integration): once Teaching Improvements ships, add a link from here to that workspace
 * for this student/check-in instead of the plain-text note below.
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  fetchStudentMetricHistory,
  type ClassMetricStudentSummary,
  type StudentMetricHistoryPoint,
} from '../../services/api';
import { SIGNAL_KEYS, SIGNAL_META, fmtSignal, signalValue } from '../learningSignals';
import { getStudentCheckins, type StudentCheckinRow } from '../../services/classOverviewApi';
import { STAGE_LABEL, STAGE_STYLE, formatDay } from '../checkin/format';
import {
  getStudentGameResults,
  listLibraryUnits,
  type LibraryUnit,
  type StudentGameResults,
} from '../../services/agentsApi';

interface StudentProfileProps {
  classId: number;
  student: ClassMetricStudentSummary;
  onBack: () => void;
}

const Spinner: React.FC = () => (
  <div className="flex items-center justify-center py-10">
    <div className="w-6 h-6 border-4 border-gray-200 border-t-[#ba3638] rounded-full animate-spin" />
  </div>
);

const StudentProfile: React.FC<StudentProfileProps> = ({ classId, student, onBack }) => {
  const studentName = `${student.firstName} ${student.lastName}`;

  // ---- Check-in signals (last 8 weeks; reuses the same series TeacherMetrics charts). ----
  const [history, setHistory] = useState<StudentMetricHistoryPoint[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setHistoryLoading(true);
    setHistoryError(null);
    fetchStudentMetricHistory(classId, student.studentId)
      .then((data) => { if (!cancelled) setHistory(data.history); })
      .catch((err) => { if (!cancelled) setHistoryError(err instanceof Error ? err.message : 'Failed to load signals.'); })
      .finally(() => { if (!cancelled) setHistoryLoading(false); });
    return () => { cancelled = true; };
  }, [classId, student.studentId]);

  const latestWeek = history.length ? history[history.length - 1] : null;

  // ---- Check-ins: per check-in completion, practice mastery, and misses. ----
  const [checkins, setCheckins] = useState<StudentCheckinRow[] | null>(null);
  const [checkinsError, setCheckinsError] = useState<string | null>(null);

  useEffect(() => {
    setCheckins(null);
    setCheckinsError(null);
    const controller = new AbortController();
    getStudentCheckins(classId, student.studentId, controller.signal)
      .then((r) => setCheckins(r.checkins))
      .catch((err) => { if (!controller.signal.aborted) setCheckinsError(err instanceof Error ? err.message : String(err)); });
    return () => controller.abort();
  }, [classId, student.studentId]);

  // ---- NEW: standalone practice-game results, filterable by module (unit) and date. ----
  const [units, setUnits] = useState<LibraryUnit[]>([]);
  const [unitFilter, setUnitFilter] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [gameResults, setGameResults] = useState<StudentGameResults | null>(null);
  const [gameResultsLoading, setGameResultsLoading] = useState(true);
  const [gameResultsError, setGameResultsError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listLibraryUnits(classId)
      .then((data) => { if (!cancelled) setUnits(data.units.filter((u) => u.unit)); })
      .catch(() => { /* module filter is a convenience; leave it as free text if this fails */ });
    return () => { cancelled = true; };
  }, [classId]);

  useEffect(() => {
    let cancelled = false;
    setGameResultsLoading(true);
    setGameResultsError(null);
    const controller = new AbortController();
    getStudentGameResults(
      classId,
      student.studentId,
      { unit: unitFilter || undefined, startDate: startDate || undefined, endDate: endDate || undefined },
      controller.signal
    )
      .then((data) => { if (!cancelled) setGameResults(data); })
      .catch((err) => { if (!cancelled) setGameResultsError(err instanceof Error ? err.message : 'Failed to load game results.'); })
      .finally(() => { if (!cancelled) setGameResultsLoading(false); });
    return () => { cancelled = true; controller.abort(); };
  }, [classId, student.studentId, unitFilter, startDate, endDate]);

  const hasFilters = !!(unitFilter || startDate || endDate);
  const clearFilters = () => { setUnitFilter(''); setStartDate(''); setEndDate(''); };

  const totalMissed = useMemo(
    () => (gameResults?.activities ?? []).reduce((sum, a) => sum + a.items_missed, 0),
    [gameResults]
  );

  return (
    <div className="space-y-6 animate-fadeIn max-w-5xl">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center px-3 py-2 rounded-lg border border-gray-300 bg-white text-sm font-medium text-gray-700 hover:text-black hover:bg-gray-50"
        >
          &larr; Back to class
        </button>
      </div>

      <div>
        <h2 className="text-3xl font-bold text-black">{studentName}</h2>
        <p className="text-sm text-gray-500 mt-1">@{student.username}</p>
      </div>

      {/* Check-in signals */}
      <section className="bg-white rounded-2xl border border-gray-200 p-4">
        <h3 className="text-lg font-bold text-black mb-3">Check-in signals</h3>
        {historyLoading ? (
          <Spinner />
        ) : historyError ? (
          <p className="text-sm text-red-600">{historyError}</p>
        ) : !latestWeek ? (
          <p className="text-sm text-gray-600">No check-in work yet.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {SIGNAL_KEYS.map((key) => (
              <span
                key={key}
                title={SIGNAL_META[key].help}
                className={`px-3 py-1.5 rounded-full text-sm font-medium ${SIGNAL_META[key].badge}`}
              >
                {SIGNAL_META[key].label}: {fmtSignal(signalValue(latestWeek, key))}
              </span>
            ))}
          </div>
        )}
      </section>

      {/* Per check-in: completion, practice mastery, and misses */}
      <section className="bg-white rounded-2xl border border-gray-200 p-4">
        <h3 className="text-lg font-bold text-black mb-1">Check-ins: practice mastery and misses</h3>
        <p className="text-xs text-gray-500 mb-3">
          Misses = check-in questions still not fixed. Practice mastery = share of this check-in's game
          cards mastered.
        </p>
        {checkinsError ? (
          <p className="text-sm text-red-600">Couldn't load check-ins: {checkinsError}</p>
        ) : checkins === null ? (
          <Spinner />
        ) : checkins.length === 0 ? (
          <p className="text-sm text-gray-600">No unit check-ins in this class yet.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {checkins.map((c) => {
              const p = c.student;
              const misses = Math.max(0, p.total - p.resolved);
              return (
                <li key={c.assignment_id} className="py-2.5 flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="font-medium text-gray-900 break-words">{c.title}</p>
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1 text-xs text-gray-600">
                      <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 ${STAGE_STYLE[p.stage].tile}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${STAGE_STYLE[p.stage].dot}`} aria-hidden="true" />
                        {STAGE_LABEL[p.stage]}
                      </span>
                      {c.lesson_date && <span>Lesson {formatDay(c.lesson_date)}</span>}
                      <span>Completion {fmtSignal(p.completion)}</span>
                      <span>Practice mastery {fmtSignal(p.practice_mastery)}</span>
                      <span className={misses > 0 ? 'text-amber-700 font-medium' : ''}>
                        {misses > 0 ? `${misses} miss${misses === 1 ? '' : 'es'} to fix` : 'No open misses'}
                      </span>
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* NEW: standalone practice-game results (study_activity_responses / game_scores), not tied
          to a check-in. GET /agents/games/students/{student_id}/results?class_id=&unit=&start_date=&end_date= */}
      <section className="bg-white rounded-2xl border border-gray-200 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
          <h3 className="text-lg font-bold text-black">Standalone practice games</h3>
          {hasFilters && (
            <button type="button" onClick={clearFilters} className="text-xs font-medium text-gray-500 hover:text-black underline">
              Clear filters
            </button>
          )}
        </div>
        <p className="text-xs text-gray-500 mb-3">
          Extra practice games (flashcards, matching, fill in the blank) made for this class, outside any
          check-in. Mastery is this student's latest answer per card.
        </p>

        <div className="flex flex-wrap items-end gap-2 mb-4">
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Module</label>
            <select
              value={unitFilter}
              onChange={(e) => setUnitFilter(e.target.value)}
              className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-sm text-gray-700"
            >
              <option value="">All modules</option>
              {units.map((u) => (
                <option key={u.unit} value={u.unit ?? ''}>{u.unit}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">From</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-sm text-gray-700"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">To</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-sm text-gray-700"
            />
          </div>
        </div>

        {gameResultsLoading ? (
          <Spinner />
        ) : gameResultsError ? (
          <p className="text-sm text-red-600">{gameResultsError}</p>
        ) : !gameResults || gameResults.activities.length === 0 ? (
          <p className="text-sm text-gray-600">
            {hasFilters ? 'No standalone game activity matches these filters.' : 'No standalone game activity yet.'}
          </p>
        ) : (
          <>
            <div className="overflow-x-auto -mx-1 px-1">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-gray-500 border-b border-gray-100">
                    <th className="py-2 pr-4 font-medium">Game</th>
                    <th className="py-2 pr-4 font-medium">Module</th>
                    <th className="py-2 pr-4 font-medium">Cards</th>
                    <th className="py-2 pr-4 font-medium">Mastered</th>
                    <th className="py-2 pr-4 font-medium">Missed</th>
                    <th className="py-2 font-medium">Accuracy</th>
                  </tr>
                </thead>
                <tbody>
                  {gameResults.activities.map((a) => (
                    <tr key={a.activity_id} className="border-b border-gray-50 last:border-0">
                      <td className="py-2.5 pr-4 text-gray-900">
                        {a.title}
                        <span className="block text-xs text-gray-500 capitalize">{a.kind.replace('_', ' ')}</span>
                      </td>
                      <td className="py-2.5 pr-4 text-gray-700">{a.unit ?? '—'}</td>
                      <td className="py-2.5 pr-4 text-gray-700">{a.items_answered}/{a.items_total}</td>
                      <td className="py-2.5 pr-4 text-gray-700">{a.items_mastered}</td>
                      <td className={`py-2.5 pr-4 ${a.items_missed > 0 ? 'text-amber-700 font-medium' : 'text-gray-700'}`}>
                        {a.items_missed}
                      </td>
                      <td className="py-2.5 text-gray-700">{fmtSignal(a.accuracy == null ? null : a.accuracy * 100)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-gray-500">
              {totalMissed > 0
                ? `${totalMissed} card${totalMissed === 1 ? '' : 's'} still missed across these games.`
                : 'Every card seen has been mastered.'}
            </p>
          </>
        )}

        {gameResults && gameResults.scores.length > 0 && (
          <div className="mt-4 pt-4 border-t border-gray-100">
            <h4 className="text-sm font-semibold text-gray-700 mb-2">Check-in game scoring</h4>
            <div className="flex flex-wrap gap-2">
              {gameResults.scores.map((s) => (
                <span key={s.assignment_id} className="px-3 py-1.5 rounded-full bg-gray-100 text-gray-700 text-xs font-medium">
                  {s.unit ?? `Assignment ${s.assignment_id}`}: {s.points} pts &middot; best streak {s.best_streak}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Recorded performance only -- no "why" here by design. */}
        <p className="mt-4 text-xs text-gray-400 italic">
          For why students are missing these cards, see Teaching Improvements (link coming soon).
        </p>
      </section>
    </div>
  );
};

export default StudentProfile;

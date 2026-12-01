import React, { useCallback, useEffect, useState } from 'react';
import { agentsFetch } from '../../services/agentsApi';
import AgentPanelShell from './AgentPanelShell';
import type { AgentPanelProps } from './registry';
import { fetchTeacherGameInsights, type TeacherGameItemInsight } from '../../services/api';

/**
 * Study games (teacher side).  Owner: Teammate D.
 * Topic picker -> POST /agents/games/run, preview of each game with the
 * reviewer's verdicts, and the STUDENT side: a game player (flashcards, matching, fill-in)
 * on the assignment page for status=published activities.
 */
interface Activity {
  activity_id: number;
  title: string;
  kind: string;
  status: string;
  attempts: number;
  items: Array<{ front: string; back: string }>;
  review: Array<{ item?: number; ok: boolean; feedback?: string; basis?: string }>;
}
type GameKind = 'flashcards' | 'matching' | 'fill_in';

const GamesPanel: React.FC<AgentPanelProps> = (props) => <GamesPanelSession key={`${props.classId}:${props.teacherToken}`} {...props} />;

const GamesPanelSession: React.FC<AgentPanelProps> = ({ classId, teacherToken }) => {
  const [acts, setActs] = useState<Activity[]>([]);
  const [topic, setTopic] = useState('Unit 3 cells');
  const [kind, setKind] = useState<GameKind>('flashcards');
  const [cards, setCards] = useState([{ front: '', back: '', concept: '' }, { front: '', back: '', concept: '' }]);
  const [creating, setCreating] = useState(false);
  const [message, setMessage] = useState('');
  const [insights, setInsights] = useState<Record<number, TeacherGameItemInsight[]>>({});
  const [loadingInsights, setLoadingInsights] = useState<number | null>(null);
  const [insightError, setInsightError] = useState('');
  const [modelReady, setModelReady] = useState(false);
  const [generating, setGenerating] = useState(false);
  const load = useCallback(() => {
    agentsFetch<{ activities: Activity[] }>(`/games/activities?class_id=${classId}`).then((r) => setActs(r.activities))
      .catch((err) => setMessage(err instanceof Error ? err.message : 'Could not load games.'));
  }, [classId]);
  useEffect(load, [load]);
  useEffect(() => {
    agentsFetch<{ models: Record<string, { key_set: boolean }> }>('/games/info')
      .then((info) => setModelReady(Boolean(info.models.generator?.key_set && info.models.reviewer?.key_set)))
      .catch(() => setModelReady(false));
  }, []);

  const createDraft = async () => {
    setCreating(true);
    setMessage('');
    try {
      const result = await agentsFetch<{ status: string }>('/games/activities/offline', {
        method: 'POST',
        body: JSON.stringify({ class_id: classId, topic, kind, items: cards }),
      });
      setMessage(result.status === 'waiting_for_approval' ? 'Draft created. Review it in the Approvals tab to publish.' : 'Draft created.');
      load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not create draft.');
    } finally {
      setCreating(false);
    }
  };

  const generateFromLibrary = async () => {
    setGenerating(true);
    setMessage('');
    try {
      const result = await agentsFetch<{ status: string }>('/games/run', {
        method: 'POST',
        body: JSON.stringify({ class_id: classId, topic, kind }),
      });
      setMessage(result.status === 'waiting_for_approval'
        ? 'Generated draft is waiting in the Approvals tab.'
        : 'Generated draft. Review it in the Approvals tab before publishing.');
      load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not generate this game.');
    } finally {
      setGenerating(false);
    }
  };

  const loadInsights = async (activityId: number) => {
    if (!teacherToken) return;
    setLoadingInsights(activityId);
    setInsightError('');
    try {
      const items = await fetchTeacherGameInsights(classId, activityId, teacherToken);
      setInsights((prev) => ({ ...prev, [activityId]: items }));
    } catch (err) {
      setInsightError(err instanceof Error ? err.message : 'Could not load game insights.');
    } finally {
      setLoadingInsights(null);
    }
  };

  return (
    <AgentPanelShell agent="games" classId={classId} onRunComplete={load}>
      <div className="bg-white rounded-xl border border-gray-200 p-5 space-y-4">
        <div>
          <h2 className="font-semibold text-gray-900">Create a study game without API calls</h2>
          <p className="text-sm text-gray-600 mt-1">Teacher-written items stay unpublished until you approve them.</p>
        </div>
        <label className="block text-sm text-gray-700">Game type
          <select value={kind} onChange={(e) => setKind(e.target.value as GameKind)}
            className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2">
            <option value="flashcards">Flashcards</option>
            <option value="matching">Matching pairs</option>
            <option value="fill_in">Fill in the blank</option>
          </select>
        </label>
        <label className="block text-sm text-gray-700">Topic
          <input value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={160}
            className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
        </label>
        <div className="space-y-3">
          {cards.map((card, index) => <div key={index} className="grid gap-2 sm:grid-cols-2">
            <input aria-label={`Card ${index + 1} prompt`} placeholder={kind === 'fill_in' ? 'Sentence with ____ blank' : kind === 'matching' ? 'Term / concept' : 'Prompt / term'} value={card.front}
              maxLength={500}
              onChange={(e) => setCards((prev) => prev.map((c, i) => i === index ? { ...c, front: e.target.value } : c))}
              className="rounded-lg border border-gray-300 px-3 py-2" />
            <input aria-label={`Card ${index + 1} answer`} placeholder={kind === 'matching' ? 'Matching definition' : 'Answer'} value={card.back}
              maxLength={500}
              onChange={(e) => setCards((prev) => prev.map((c, i) => i === index ? { ...c, back: e.target.value } : c))}
              className="rounded-lg border border-gray-300 px-3 py-2" />
            <input aria-label={`Card ${index + 1} concept`} placeholder="Concept label (optional, groups practice evidence)" value={card.concept} maxLength={160}
              onChange={(e) => setCards((prev) => prev.map((c, i) => i === index ? { ...c, concept: e.target.value } : c))}
              className="rounded-lg border border-gray-300 px-3 py-2 sm:col-span-2" />
          </div>)}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setCards((prev) => [...prev, { front: '', back: '', concept: '' }])} disabled={cards.length >= 40}
            className="rounded-lg border border-gray-300 px-3 py-2 text-sm disabled:opacity-50">Add card</button>
          <button type="button" onClick={createDraft} disabled={creating || !topic.trim() || cards.length < 2 || cards.some((c) => !c.front.trim() || !c.back.trim())}
            className="rounded-lg bg-black px-3 py-2 text-sm text-white disabled:opacity-50">{creating ? 'Creating…' : 'Create draft for approval'}</button>
          <button type="button" onClick={generateFromLibrary} disabled={!modelReady || generating || !topic.trim()}
            title={modelReady ? 'Generate from retrieved course files' : 'Configure both games model roles first'}
            className="rounded-lg border border-[#ba3638] px-3 py-2 text-sm font-medium text-[#ba3638] disabled:opacity-50">
            {generating ? 'Generating…' : 'Generate from course materials'}
          </button>
        </div>
        {!modelReady && <p className="text-xs text-gray-500">Model generation is unavailable until both configured model roles are ready. Manual drafts work offline.</p>}
        {message && <p role="status" className="text-sm text-gray-700">{message}</p>}
      </div>
      <div className="bg-white rounded-xl border border-gray-200 p-5 space-y-3">
        {acts.length === 0 && <p className="text-sm text-gray-600">No games yet.</p>}
        {acts.map((a) => (
          <div key={a.activity_id} className="border border-gray-200 rounded-lg p-3">
            <div className="flex justify-between text-sm">
              <span className="font-medium">{a.title} <span className="text-gray-500">({a.kind}, {a.attempts} round(s))</span></span>
              <span className={a.status === 'published' ? 'text-green-700' : 'text-amber-700'}>{a.status}</span>
            </div>
            <ul className="text-sm text-gray-700 mt-2 list-disc pl-5">
              {a.items.map((it, i) => <li key={i}>{it.front} → {it.back}</li>)}
            </ul>
            {a.review.length > 0 && <details className="mt-3 text-sm">
              <summary className="cursor-pointer font-medium text-gray-700">Review notes</summary>
              <ul className="mt-2 space-y-1 pl-5">
                {a.review.map((v, i) => <li key={i} className={v.ok ? 'text-green-700' : 'text-red-700'}>
                  Item {(v.item ?? i) + 1}: {v.ok ? (v.basis ?? 'passed review') : (v.feedback || 'needs revision')}
                </li>)}
              </ul>
            </details>}
            {a.status === 'published' && <div className="mt-3">
              {teacherToken ? <button type="button" onClick={() => loadInsights(a.activity_id)} disabled={loadingInsights === a.activity_id}
                className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm disabled:opacity-50">
                {loadingInsights === a.activity_id ? 'Loading…' : 'View practice signals'}
              </button> : <p className="text-xs text-amber-700">Sign in again to view student practice signals.</p>}
              {insightError && loadingInsights === null && <p role="alert" className="mt-2 text-sm text-red-700">{insightError}</p>}
              {insights[a.activity_id] && <div className="mt-3 space-y-2" aria-label="Aggregated practice signals">
                {insights[a.activity_id].map((item) => <div key={item.itemIndex} className="rounded-lg bg-gray-50 p-3 text-sm">
                  <p className="font-medium text-gray-800">{item.prompt}</p>
                  <p className="mt-1 text-gray-600">{item.responses} response(s) · {item.knowIt} {a.kind === 'flashcards' ? 'know it' : 'correct'} · {item.practiceAgain} practice again</p>
                </div>)}
                {insights[a.activity_id].every((item) => item.responses === 0) && <p className="text-xs text-gray-500">No student ratings yet.</p>}
              </div>}
            </div>}
          </div>
        ))}
      </div>
    </AgentPanelShell>
  );
};

export default GamesPanel;

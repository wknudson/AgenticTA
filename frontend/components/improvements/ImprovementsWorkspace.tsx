import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { AgentPanelProps } from '../agents/registry';
import { getRun, listRuns, startRun, type MaterialsRun, type MaterialsRunSummary } from '../agents/materials/materialsApi';
import { useDecide } from '../agents/materials/ChangeCards';
import DraftRunPanel from './DraftReview';
import InsightThread from './InsightThread';
import ReviewQueue from './ReviewQueue';
import { dismissInsight, listInsights, requestDraft, runInsightAnalysis, type Insight } from './api';

type Tab = 'threads' | 'queue';

/**
 * Teaching Improvements: student evidence -> recurring difficulty -> suggested improvement
 * -> draft revision -> teacher review -> approved update, as one connected workspace.
 *
 * Shows `misconception_insights` (steps 1-2), the materials agent's draft runs (steps 3-4)
 * and their approvals (steps 5-6) — see InsightThread.tsx and DraftReview.tsx for the
 * per-topic thread, api.ts for the endpoints, and ReviewQueue.tsx for the cross-agent tab.
 *
 * IMPORTANT: there are always TWO separate approvals per suggestion. Approving a suggestion
 * only sends it to Materials to draft (InsightThread's "Approve suggestion & request draft").
 * Approving the resulting revision is a second, separate decision that actually publishes
 * the file/assignment change (DraftReview's "Approve for publication"). Never merge these
 * into one button.
 */
const ImprovementsWorkspace: React.FC<AgentPanelProps> = ({ classId, onNavigateView }) => {
  const [tab, setTab] = useState<Tab>('threads');

  // ---- Insights (evidence -> recurring difficulty -> suggestion)
  const [insights, setInsights] = useState<Insight[]>([]);
  const [insightsLoading, setInsightsLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [perInsightBusy, setPerInsightBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadInsights = useCallback((signal?: AbortSignal) => {
    setInsightsLoading(true);
    return listInsights(classId, signal)
      .then((r) => { if (!signal?.aborted) setInsights(r.insights); })
      .catch((e) => { if (!signal?.aborted) setError(e instanceof Error ? e.message : String(e)); })
      .finally(() => { if (!signal?.aborted) setInsightsLoading(false); });
  }, [classId]);

  useEffect(() => {
    const controller = new AbortController();
    setInsights([]); setError(null); setNotice(null);
    loadInsights(controller.signal);
    return () => controller.abort();
  }, [loadInsights]);

  // ---- Draft revisions: a materials run per insight the teacher sent to drafting this
  // session (the thread id isn't stored on the insight by the backend, so we track it
  // ourselves once requestDraft/startRun hands one back), plus every other run the class
  // has going (so freeform requests, and drafts requested in an earlier session, show too).
  const [threadByInsight, setThreadByInsight] = useState<Record<number, string>>({});
  const [runs, setRuns] = useState<Record<string, MaterialsRun | null | undefined>>({});
  const [runSummaries, setRunSummaries] = useState<MaterialsRunSummary[]>([]);
  const [expandedRuns, setExpandedRuns] = useState<Set<string>>(new Set());

  const loadRunSummaries = useCallback(() => {
    listRuns(classId).then((r) => setRunSummaries(r.runs)).catch(() => { /* non-fatal: the list below is best-effort */ });
  }, [classId]);
  useEffect(() => { setRunSummaries([]); loadRunSummaries(); }, [classId, loadRunSummaries]);

  const loadRun = useCallback((threadId: string) => {
    getRun(threadId, classId)
      .then((run) => setRuns((r) => ({ ...r, [threadId]: run })))
      .catch(() => setRuns((r) => ({ ...r, [threadId]: null })));
  }, [classId]);

  const trackedThreadIds = useMemo(
    () => Array.from(new Set([...Object.values(threadByInsight), ...expandedRuns])),
    [threadByInsight, expandedRuns],
  );

  // Fetch any tracked thread we haven't loaded yet.
  useEffect(() => {
    trackedThreadIds.forEach((id) => { if (!(id in runs)) loadRun(id); });
  }, [trackedThreadIds, runs, loadRun]);

  // Poll while any tracked run is still working.
  useEffect(() => {
    const running = trackedThreadIds.filter((id) => runs[id]?.status === 'running');
    if (running.length === 0) return;
    const timer = window.setInterval(() => running.forEach(loadRun), 1500);
    return () => window.clearInterval(timer);
  }, [trackedThreadIds, runs, loadRun]);

  const refreshAfterDecision = useCallback(() => {
    trackedThreadIds.forEach(loadRun);
    loadRunSummaries();
    loadInsights();
  }, [trackedThreadIds, loadRun, loadRunSummaries, loadInsights]);

  const { decide, busy: decideBusy, error: decideError } = useDecide(refreshAfterDecision);

  // ---- Actions on an insight (approval 1 of 2: suggestion -> drafting, or dismiss)
  const handleDismiss = async (insight: Insight) => {
    setPerInsightBusy(insight.insight_id); setError(null); setNotice(null);
    try {
      await dismissInsight(insight.insight_id, classId);
      setNotice(`Dismissed "${insight.topic}".`);
      await loadInsights();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPerInsightBusy(null);
    }
  };

  // POST .../insights/{id}/draft runs the materials agent synchronously, flips the insight to
  // 'sent_to_materials' and returns that run's RunResult. Refresh the insight first, then
  // load the run by its thread_id so DraftRunPanel shows the proposed changes under it.
  const handleRequestDraft = async (insight: Insight) => {
    setPerInsightBusy(insight.insight_id); setError(null); setNotice(null);
    try {
      const result = await requestDraft(insight.insight_id, classId);
      await loadInsights();
      const threadId = typeof result.thread_id === 'string' ? result.thread_id : '';
      if (threadId) {
        setThreadByInsight((m) => ({ ...m, [insight.insight_id]: threadId }));
        loadRun(threadId);
      }
      setNotice(
        result.status === 'waiting_for_approval'
          ? 'Draft ready. Review the proposed change below; publishing it is a separate approval.'
          : threadId ? 'Draft requested. The result is below.' : 'Draft requested.',
      );
      loadRunSummaries();
    } catch (e) {
      // Shows the backend's detail (e.g. a 503 naming the missing model config, or a 409 when
      // the insight was already reviewed); reload so a stale 'new' insight updates.
      setError(e instanceof Error ? e.message : String(e));
      loadInsights();
    } finally {
      setPerInsightBusy(null);
    }
  };

  // ---- Freeform "ask for a materials update" (no misconception suggestion first) —
  // adapted from MaterialsPanel.tsx's instruction box, same backend call.
  const [instruction, setInstruction] = useState('');
  const [starting, setStarting] = useState(false);
  const submitInstruction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!instruction.trim()) return;
    setStarting(true); setError(null);
    try {
      const { thread_id } = await startRun(classId, instruction.trim(), 'workers');
      setExpandedRuns((s) => new Set(s).add(thread_id));
      loadRun(thread_id);
      loadRunSummaries();
      setInstruction('');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setStarting(false);
    }
  };

  // Runs already shown inline under an insight shouldn't also clutter the generic list.
  const insightThreadIds = useMemo(() => new Set(Object.values(threadByInsight)), [threadByInsight]);
  const otherRuns = runSummaries.filter((r) => !insightThreadIds.has(r.thread_id));

  const toggleExpanded = (threadId: string) => {
    setExpandedRuns((s) => {
      const next = new Set(s);
      if (next.has(threadId)) next.delete(threadId); else next.add(threadId);
      return next;
    });
  };

  const runAnalysis = async () => {
    setAnalyzing(true); setError(null); setNotice(null);
    try {
      const r = await runInsightAnalysis(classId);
      setNotice(`Analyzed ${r.questions_analyzed} of ${r.chats_read} recent chats; found ${r.insights_found} new topic(s) in ${r.latency_seconds}s.`);
      await loadInsights();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setAnalyzing(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-4">
      <div className="bg-white rounded-xl border border-gray-200 p-5">
        <h1 className="text-xl font-semibold text-gray-900">Teaching Improvements</h1>
        <p className="text-sm text-gray-600 mt-1 max-w-2xl">
          From a recurring misconception to a published fix, in one place — plus every pending
          approval across the class. Every suggestion still needs two separate sign-offs: one to
          draft it, another to publish it.
        </p>
      </div>

      <div className="flex gap-1 border-b border-gray-200">
        {(['threads', 'queue'] as Tab[]).map((t) => (
          <button key={t} type="button" onClick={() => setTab(t)}
            className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px ${tab === t ? 'border-black text-gray-900' : 'border-transparent text-gray-500 hover:text-gray-800'}`}>
            {t === 'threads' ? 'Misconception threads' : 'Review queue'}
          </button>
        ))}
      </div>

      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {decideError && <p className="text-sm text-red-700">{decideError}</p>}
      {notice && <p role="status" className="text-sm text-green-800">{notice}</p>}

      {tab === 'threads' ? (
        <>
          <div className="bg-white rounded-xl border border-gray-200 p-5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-gray-600">Names, emails and phone numbers are masked first; only aggregate timing and counts are traced.</p>
              <button type="button" onClick={runAnalysis} disabled={analyzing}
                className="px-3 py-1.5 text-sm rounded-lg bg-black text-white hover:bg-gray-800 disabled:opacity-50 shrink-0">
                {analyzing ? 'Analyzing…' : 'Analyze course chats'}
              </button>
            </div>
          </div>

          {insightsLoading && <p className="text-sm text-gray-500 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Loading…</p>}
          {!insightsLoading && insights.length === 0 && (
            <p className="text-sm text-gray-600">No recurring misunderstandings yet. Analyze course chats above, or check back after the next check-in.</p>
          )}
          {insights.map((insight) => (
            <InsightThread
              key={insight.insight_id}
              insight={insight}
              busy={perInsightBusy === insight.insight_id}
              onDismiss={handleDismiss}
              onRequestDraft={handleRequestDraft}
              run={threadByInsight[insight.insight_id] ? runs[threadByInsight[insight.insight_id]] : undefined}
              draftRequested={!!threadByInsight[insight.insight_id]}
              decide={decide}
              decideBusy={decideBusy !== null}
              onChanged={refreshAfterDecision}
            />
          ))}

          <form onSubmit={submitInstruction} className="bg-white rounded-xl border border-gray-200 p-5 space-y-3">
            <label htmlFor="improvements-instruction" className="block text-sm font-medium text-gray-900">
              Or ask for a materials update directly (no misconception suggestion needed)
            </label>
            <textarea id="improvements-instruction" value={instruction} onChange={(e) => setInstruction(e.target.value)} rows={2}
              placeholder="e.g. Push Unit 3 back a week and add a section on enzymes"
              className="w-full text-sm border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-black/10" />
            <div className="flex justify-end">
              <button type="submit" disabled={starting || !instruction.trim()}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-black text-white hover:bg-gray-800 disabled:opacity-50">
                {starting ? 'Starting…' : 'Draft the changes'}
              </button>
            </div>
          </form>

          {otherRuns.length > 0 && (
            <div className="space-y-2">
              <h2 className="text-base font-semibold text-gray-900">Other draft materials updates</h2>
              <p className="text-xs text-gray-500">Requests not tied to a misconception above — freeform instructions, or drafts requested in an earlier session.</p>
              {otherRuns.map((r) => (
                <div key={r.thread_id} className="bg-white rounded-xl border border-gray-200 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm text-gray-900 truncate">{r.instruction}</p>
                      <p className="text-xs text-gray-500">{new Date(r.created_at).toLocaleString()} · {r.status}</p>
                    </div>
                    <button type="button" onClick={() => toggleExpanded(r.thread_id)}
                      className="text-sm px-3 py-1.5 rounded-lg border border-gray-300 hover:bg-gray-50 shrink-0">
                      {expandedRuns.has(r.thread_id) ? 'Hide' : 'Review'}
                    </button>
                  </div>
                  {expandedRuns.has(r.thread_id) && (
                    <div className="mt-3">
                      <DraftRunPanel run={runs[r.thread_id]} decide={decide} busy={decideBusy !== null} onChanged={refreshAfterDecision} />
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        <ReviewQueue classId={classId} onNavigateView={onNavigateView} onOpenHere={() => setTab('threads')} />
      )}
    </div>
  );
};

export default ImprovementsWorkspace;

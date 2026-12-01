import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Circle, CircleDot, Loader2 } from 'lucide-react';
import AgentPanelShell from './AgentPanelShell';
import { AssignmentCard, RevisionCard, StatusBadge, useDecide } from './materials/ChangeCards';
import { getRun, listRuns, MaterialsRun, MaterialsRunSummary, startRun, Step, Todo } from './materials/materialsApi';
import type { AgentPanelProps } from './registry';

/**
 * Materials update.  Owner: Logan.
 * One instruction -> a planner finds every affected document and assignment -> a cheaper editor
 * model drafts each document's edits -> the teacher reviews side-by-side diffs and approves or
 * rejects each change here (or in the Approvals tab; they're the same rows).
 */
const EXAMPLES = [
  'Push the Unit 3 quiz back one week.',
  'Move everything in Unit 3 one week later.',
  'Add a short section on fermentation to the Cellular Respiration notes.',
];

const RUN_STATUS: Record<string, { label: string; cls: string }> = {
  running: { label: 'Working…', cls: 'bg-blue-50 text-blue-800 border-blue-200' },
  waiting_for_approval: { label: 'Waiting for your review', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  done: { label: 'Done', cls: 'bg-green-50 text-green-800 border-green-200' },
  error: { label: 'Error', cls: 'bg-red-50 text-red-700 border-red-200' },
};

const MODE_LABEL: Record<string, string> = { workers: 'planner + editors', solo: 'planner only', offline: 'offline demo' };

const TOOL_LABEL: Record<string, string> = {
  write_todos: 'Updated the plan',
  list_files: 'Listed the library',
  search_library: 'Searched the library',
  read_file: 'Read a document',
  list_assignments: 'Listed assignments',
  shift_dates: 'Computed new dates',
  draft_revision: 'Editor drafted a revision',
  apply_revision: 'Asked to apply a revision',
  update_assignment: 'Asked to change an assignment',
};

const TodoIcon: React.FC<{ status: Todo['status'] }> = ({ status }) =>
  status === 'completed' ? <CheckCircle2 className="w-4 h-4 text-green-600 shrink-0 mt-0.5" />
    : status === 'in_progress' ? <CircleDot className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
      : <Circle className="w-4 h-4 text-gray-300 shrink-0 mt-0.5" />;

const stepTone: Record<string, string> = {
  done: 'text-gray-800', pending: 'text-amber-700', error: 'text-red-700', rejected: 'text-red-700',
};

const StepLine: React.FC<{ step: Step }> = ({ step }) => {
  if (step.kind === 'message') return <li className="text-gray-600 italic whitespace-pre-wrap">“{step.text}”</li>;
  if (step.tool === 'write_todos') return <li className="text-gray-500">{TOOL_LABEL.write_todos}</li>;
  const arg = (step.args.query ?? step.args.file_id ?? step.args.draft_file_id ?? step.args.assignment_id ?? '') as string | number;
  return (
    <li className={stepTone[step.status] ?? 'text-gray-800'}>
      <span className="font-medium">{TOOL_LABEL[step.tool] ?? step.tool}</span>
      {arg !== '' && <span className="text-gray-500"> ({String(arg)})</span>}
      {step.result && <span className="text-gray-600"> → {step.result}</span>}
      {step.status === 'pending' && <span className="text-amber-700"> → waiting for your approval</span>}
    </li>
  );
};

const fmt = (n: number) => n.toLocaleString();

const MaterialsPanel: React.FC<AgentPanelProps> = ({ classId }) => {
  const [runs, setRuns] = useState<MaterialsRunSummary[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [run, setRun] = useState<MaterialsRun | null>(null);
  const [instruction, setInstruction] = useState('');
  const [mode, setMode] = useState<'workers' | 'solo'>('workers');
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSteps, setShowSteps] = useState(false);
  const [approvingAll, setApprovingAll] = useState(false);
  const selectedRef = useRef<string | null>(null);
  selectedRef.current = selected;

  const loadRuns = useCallback(async (selectNewest = false) => {
    try {
      const r = await listRuns(classId);
      setRuns(r.runs);
      if ((selectNewest || !selectedRef.current) && r.runs.length) setSelected(r.runs[0].thread_id);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [classId]);

  const loadRun = useCallback(async () => {
    const id = selectedRef.current;
    if (!id) return;
    try {
      const detail = await getRun(id, classId);
      if (selectedRef.current === id) setRun(detail);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [classId]);

  useEffect(() => {
    setSelected(null);
    setRun(null);
    loadRuns(true);
  }, [classId, loadRuns]);

  useEffect(() => {
    setRun(null);
    loadRun();
  }, [selected, loadRun]);

  // Live plan: poll while the agent is working.
  useEffect(() => {
    if (run?.status !== 'running') return;
    const t = window.setInterval(loadRun, 1500);
    return () => window.clearInterval(t);
  }, [run?.status, loadRun]);

  const refresh = useCallback(() => {
    loadRun();
    loadRuns();
  }, [loadRun, loadRuns]);

  const { decide, busy, error: decideError } = useDecide(refresh);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!instruction.trim()) return;
    setStarting(true);
    setError(null);
    try {
      const r = await startRun(classId, instruction.trim(), mode);
      await loadRuns();
      setSelected(r.thread_id);
      setInstruction('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setStarting(false);
    }
  };

  const pendingIds = run
    ? [
        ...run.revisions.filter((r) => r.status === 'draft' && r.approval?.status === 'pending').map((r) => r.approval!.approval_id),
        ...run.assignment_changes.filter((c) => c.status === 'pending').map((c) => c.approval_id),
      ]
    : [];

  const approveAll = async () => {
    setApprovingAll(true);
    try {
      for (const id of pendingIds) await decide(id, 'approve');
    } finally {
      setApprovingAll(false);
    }
  };

  const visibleRevisions = run?.revisions.filter((r) => r.status !== 'superseded') ?? [];
  const status = run ? RUN_STATUS[run.status] ?? RUN_STATUS.done : null;

  return (
    <AgentPanelShell
      agent="materials"
      classId={classId}
      onRunComplete={() => loadRuns(true)}
      summarizeResult={(r) => {
        const res = r as { status?: string; approval_groups?: string[] };
        return res.status === 'waiting_for_approval'
          ? 'Offline demo: the Unit 3 quiz moves one week in every document that mentions it. Review the drafts below.'
          : `Demo finished (${res.status ?? 'unknown'}).`;
      }}
    >
      <form onSubmit={submit} className="bg-white rounded-xl border border-gray-200 p-5 space-y-3">
        <label htmlFor="materials-instruction" className="block text-sm font-medium text-gray-900">
          What should change?
        </label>
        <textarea
          id="materials-instruction"
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
          rows={2}
          placeholder="e.g. Push Unit 3 back a week and add a section on photosynthesis"
          className="w-full text-sm border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-black/10"
        />
        <div className="flex flex-wrap gap-2">
          {EXAMPLES.map((ex) => (
            <button key={ex} type="button" onClick={() => setInstruction(ex)}
              className="text-xs px-2 py-1 rounded-md border border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100">
              {ex}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-sm text-gray-700">
            <span className="text-gray-500">How it works:</span>
            <label className="flex items-center gap-1.5">
              <input type="radio" name="materials-mode" checked={mode === 'workers'} onChange={() => setMode('workers')} />
              Planner + editors
            </label>
            <label className="flex items-center gap-1.5" title="Baseline for the evaluation: the strong model reads every document and writes the edits itself">
              <input type="radio" name="materials-mode" checked={mode === 'solo'} onChange={() => setMode('solo')} />
              Planner only (comparison)
            </label>
          </div>
          <button type="submit" disabled={starting || !instruction.trim()}
            className="px-4 py-2 text-sm font-medium rounded-lg bg-black text-white hover:bg-gray-800 disabled:opacity-50">
            {starting ? 'Starting…' : 'Draft the changes'}
          </button>
        </div>
        <p className="text-xs text-gray-500">
          Nothing changes until you approve it. Revisions are saved as new versions; the originals are archived, never overwritten.
        </p>
        {error && <p className="text-sm text-red-700">{error}</p>}
      </form>

      {runs.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-gray-600">Instruction:</span>
          <select value={selected ?? ''} onChange={(e) => setSelected(e.target.value)}
            className="max-w-full sm:max-w-xl border border-gray-300 rounded-lg px-2 py-1 text-sm bg-white">
            {runs.map((r) => (
              <option key={r.thread_id} value={r.thread_id}>
                {new Date(r.created_at).toLocaleString()} · {r.instruction.slice(0, 70)} ({RUN_STATUS[r.status]?.label ?? r.status})
              </option>
            ))}
          </select>
        </div>
      )}

      {run && status && (
        <>
          <div className="bg-white rounded-xl border border-gray-200 p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs uppercase tracking-wide text-gray-500">Instruction · {MODE_LABEL[run.mode] ?? run.mode}</p>
                <h2 className="text-base font-medium text-gray-900">{run.instruction}</h2>
              </div>
              <span className={`inline-flex items-center gap-1.5 text-xs px-2 py-1 rounded-md border ${status.cls}`}>
                {run.status === 'running' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {status.label}
              </span>
            </div>

            <div>
              <h3 className="text-sm font-medium text-gray-900 mb-2">Plan</h3>
              {run.todos.length === 0 ? (
                <p className="text-sm text-gray-500">{run.status === 'running' ? 'The planner is reading your instruction…' : 'No plan recorded.'}</p>
              ) : (
                <ul className="space-y-1.5">
                  {run.todos.map((t, i) => (
                    <li key={i} className={`flex gap-2 text-sm ${t.status === 'completed' ? 'text-gray-500' : 'text-gray-900'}`}>
                      <TodoIcon status={t.status} />
                      <span>{t.content}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <button type="button" onClick={() => setShowSteps((v) => !v)} className="text-sm text-gray-700 hover:text-gray-900 hover:underline underline-offset-2">
                {showSteps ? 'Hide' : 'Show'} every step ({run.steps.filter((s) => s.kind === 'tool').length} tool calls)
              </button>
              {showSteps && (
                <ol className="mt-2 space-y-1 text-xs list-decimal list-inside bg-gray-50 border border-gray-200 rounded-lg p-3">
                  {run.steps.map((s, i) => <StepLine key={i} step={s} />)}
                </ol>
              )}
            </div>

            {run.error && <p className="text-sm text-red-700 whitespace-pre-wrap">{run.error}</p>}
            {run.output && run.status === 'done' && (
              <div className="text-sm text-gray-900 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 whitespace-pre-wrap">{run.output}</div>
            )}

            <div className="flex flex-wrap gap-2 text-xs text-gray-600">
              {Object.entries(run.usage.models).map(([role, m]) => (
                <span key={role} className="px-2 py-1 rounded-md border border-gray-200 bg-gray-50">{role}: {m}</span>
              ))}
              {run.mode !== 'offline' && (
                <span className="px-2 py-1 rounded-md border border-gray-200 bg-gray-50">
                  planner {fmt(run.usage.planner.input_tokens)} in / {fmt(run.usage.planner.output_tokens)} out ({run.usage.planner.calls} calls)
                </span>
              )}
              {run.usage.editor.calls > 0 && (
                <span className="px-2 py-1 rounded-md border border-gray-200 bg-gray-50">
                  editors {fmt(run.usage.editor.input_tokens)} in / {fmt(run.usage.editor.output_tokens)} out ({run.usage.editor.calls} jobs)
                </span>
              )}
              <span className="px-2 py-1 rounded-md border border-gray-200 bg-gray-50">agent time {run.usage.agent_seconds.toFixed(1)}s</span>
            </div>
          </div>

          {(visibleRevisions.length > 0 || run.assignment_changes.length > 0) && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-gray-900">
                Proposed changes ({visibleRevisions.length} document{visibleRevisions.length === 1 ? '' : 's'}, {run.assignment_changes.length} assignment{run.assignment_changes.length === 1 ? '' : 's'})
              </h2>
              {pendingIds.length > 1 && (
                <button type="button" onClick={approveAll} disabled={approvingAll || busy !== null}
                  className="px-3 py-1.5 text-sm rounded-lg border border-green-600 text-green-700 hover:bg-green-50 disabled:opacity-50">
                  {approvingAll ? 'Approving…' : `Approve all ${pendingIds.length}`}
                </button>
              )}
            </div>
          )}
          {run.pending_approvals > 0 && (
            <p className="text-xs text-gray-600 -mt-2">
              The agent waits until every change below is decided, then applies the approved ones together. <StatusBadge status="pending" /> items are not applied yet.
            </p>
          )}
          {decideError && <p className="text-sm text-red-700">{decideError}</p>}
          {visibleRevisions.map((rev) => (
            <RevisionCard key={rev.revision_id} rev={rev} decide={decide} busy={busy !== null || approvingAll} onChanged={refresh} />
          ))}
          {run.assignment_changes.map((c) => (
            <AssignmentCard key={c.approval_id} change={c} decide={decide} busy={busy !== null || approvingAll} />
          ))}
          {run.status === 'running' && visibleRevisions.length === 0 && (
            <p className="text-sm text-gray-500 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Drafts appear here as the editors finish.</p>
          )}
        </>
      )}
    </AgentPanelShell>
  );
};

export default MaterialsPanel;

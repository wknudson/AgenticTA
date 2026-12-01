import React, { useState } from 'react';
import { AlertTriangle, Calendar, Check, Download, FileText, Undo2, X } from 'lucide-react';
import { decideApproval } from '../../../services/agentsApi';
import DiffView from './DiffView';
import { AssignmentChange, downloadRevisionDocx, Revision, revertRevision } from './materialsApi';

/** Approve / reject buttons shared by both cards.  Decisions go through the shared Approvals API. */
export type Decide = (approvalId: number, type: 'approve' | 'edit' | 'reject', extra?: { edited_args?: Record<string, unknown>; message?: string }) => Promise<void>;

export const useDecide = (onDone: () => void) => {
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const decide: Decide = async (approvalId, type, extra) => {
    setBusy(approvalId);
    setError(null);
    try {
      await decideApproval(approvalId, { type, ...extra });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
      onDone();
    }
  };
  return { decide, busy, error };
};

const STATUS: Record<string, { label: string; cls: string }> = {
  draft: { label: 'Waiting for you', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  pending: { label: 'Waiting for you', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  applied: { label: 'Applied', cls: 'bg-green-50 text-green-800 border-green-200' },
  approved: { label: 'Applied', cls: 'bg-green-50 text-green-800 border-green-200' },
  edited: { label: 'Applied (your edit)', cls: 'bg-green-50 text-green-800 border-green-200' },
  queued: { label: 'Approved · applies once everything is decided', cls: 'bg-green-50 text-green-700 border-green-200' },
  not_applied: { label: "Approved, but couldn't apply (see the steps)", cls: 'bg-red-50 text-red-700 border-red-200' },
  rejected: { label: 'Rejected', cls: 'bg-red-50 text-red-700 border-red-200' },
  superseded: { label: 'Replaced by a newer draft', cls: 'bg-gray-50 text-gray-600 border-gray-200' },
  reverted: { label: 'Reverted', cls: 'bg-gray-50 text-gray-600 border-gray-200' },
};

export const StatusBadge: React.FC<{ status: string }> = ({ status }) => {
  const s = STATUS[status] ?? { label: status, cls: 'bg-gray-50 text-gray-700 border-gray-200' };
  return <span className={`text-xs px-2 py-0.5 rounded-md border ${s.cls}`}>{s.label}</span>;
};

const RejectBox: React.FC<{ onReject: (msg: string) => void; onCancel: () => void; busy: boolean }> = ({ onReject, onCancel, busy }) => {
  const [msg, setMsg] = useState('');
  return (
    <div className="flex flex-wrap items-center gap-2 w-full">
      <input
        autoFocus
        value={msg}
        onChange={(e) => setMsg(e.target.value)}
        placeholder="Why? (optional, sent back to the agent so it can fix it)"
        className="flex-1 min-w-[16rem] text-sm border border-gray-300 rounded-lg px-2 py-1.5"
      />
      <button type="button" disabled={busy} onClick={() => onReject(msg)}
        className="px-3 py-1.5 text-sm rounded-lg bg-red-600 text-white hover:bg-red-700 disabled:opacity-50">
        Reject
      </button>
      <button type="button" onClick={onCancel} className="px-3 py-1.5 text-sm rounded-lg border border-gray-300 hover:bg-gray-50">
        Cancel
      </button>
    </div>
  );
};

export const RevisionCard: React.FC<{ rev: Revision; decide: Decide; busy: boolean; onChanged: () => void }> = ({ rev, decide, busy, onChanged }) => {
  const [rejecting, setRejecting] = useState(false);
  const [reverting, setReverting] = useState(false);
  const [showEdits, setShowEdits] = useState(false);
  const pending = rev.approval?.status === 'pending' && rev.status === 'draft';
  // The agent applies a group of changes only after the last one is decided.
  const shown = rev.status !== 'draft' ? rev.status
    : rev.approval?.status === 'rejected' ? 'rejected'
      : rev.approval && rev.approval.status !== 'pending' ? 'queued' : 'draft';
  const s = rev.diff.stats;

  const [cardError, setCardError] = useState<string | null>(null);

  const revert = async () => {
    if (!window.confirm(`Put version ${rev.base_version} of “${rev.title}” back? The revision stays archived, nothing is deleted.`)) return;
    setReverting(true);
    setCardError(null);
    try {
      await revertRevision(rev.draft_file_id);
    } catch (e) {
      setCardError(e instanceof Error ? e.message : String(e));
    } finally {
      setReverting(false);
      onChanged();
    }
  };

  const download = () => {
    setCardError(null);
    downloadRevisionDocx(rev.draft_file_id, rev.file_name).catch((e) =>
      setCardError(e instanceof Error ? e.message : String(e)));
  };

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-gray-500 shrink-0" />
            <h3 className="font-medium text-gray-900 truncate">{rev.title}</h3>
            <StatusBadge status={shown} />
          </div>
          <p className="text-xs text-gray-500 mt-0.5">
            {rev.base_file_name} · v{rev.base_version} → v{rev.version}
            {rev.unit ? ` · ${rev.unit}` : ''} · {s.changed} changed, {s.added} added, {s.removed} removed line{s.removed === 1 ? '' : 's'}
            {rev.editor ? ` · edited by ${rev.editor}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={download}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-sm rounded-lg border border-gray-300 hover:bg-gray-50"
            title={rev.docx_layout === 'preserved' ? 'Your original .docx with only these edits applied' : 'Generated from the revised text'}>
            <Download className="w-4 h-4" /> .docx
          </button>
          {rev.status === 'applied' && (
            <button type="button" onClick={revert} disabled={reverting}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-sm rounded-lg border border-gray-300 hover:bg-gray-50 disabled:opacity-50">
              <Undo2 className="w-4 h-4" /> Revert
            </button>
          )}
        </div>
      </div>

      {cardError && <p className="text-sm text-red-700">{cardError}</p>}
      {rev.summary && <p className="text-sm text-gray-800">{rev.summary}</p>}
      {rev.warnings.length > 0 && (
        <div className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          {rev.warnings.map((w, i) => (
            <p key={i} className="flex gap-1.5"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> {w}</p>
          ))}
        </div>
      )}
      {rev.failed.length > 0 && (
        <p className="text-xs text-gray-600">
          {rev.failed.length} proposed edit{rev.failed.length === 1 ? '' : 's'} could not be applied and {rev.failed.length === 1 ? 'is' : 'are'} not in this draft
          ({rev.failed.map((f) => f.error).join('; ')}).
        </p>
      )}

      <DiffView rows={rev.diff.rows} leftLabel={`Current (v${rev.base_version})`} rightLabel={`Proposed (v${rev.version})`} />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" onClick={() => setShowEdits((v) => !v)} className="text-xs text-gray-600 hover:text-gray-900 underline-offset-2 hover:underline">
          {showEdits ? 'Hide' : 'Show'} what the planner asked for
        </button>
        {pending && rev.approval && !rejecting && (
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => decide(rev.approval!.approval_id, 'approve')}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-sm rounded-lg bg-green-600 text-white hover:bg-green-700 disabled:opacity-50">
              <Check className="w-4 h-4" /> Approve
            </button>
            <button type="button" disabled={busy} onClick={() => setRejecting(true)}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-sm rounded-lg border border-red-300 text-red-700 hover:bg-red-50 disabled:opacity-50">
              <X className="w-4 h-4" /> Reject
            </button>
          </div>
        )}
        {pending && rejecting && rev.approval && (
          <RejectBox busy={busy} onCancel={() => setRejecting(false)}
            onReject={(message) => decide(rev.approval!.approval_id, 'reject', { message: message || undefined })} />
        )}
      </div>
      {showEdits && (
        <div className="text-xs bg-gray-50 border border-gray-200 rounded-lg p-3 space-y-2">
          <p className="text-gray-800 whitespace-pre-wrap"><span className="font-medium">Instructions:</span> {rev.instructions}</p>
          {rev.date_changes.length > 0 && (
            <p className="text-gray-700"><span className="font-medium">Date changes:</span> {rev.date_changes.map((d) => `${d.old} → ${d.new}`).join(', ')}</p>
          )}
          <p className="text-gray-500">
            {rev.edits.length} edit{rev.edits.length === 1 ? '' : 's'} applied
            {rev.usage.input_tokens != null && ` · editor used ${rev.usage.input_tokens} in / ${rev.usage.output_tokens} out tokens in ${((rev.usage.latency_ms ?? 0) / 1000).toFixed(1)}s`}
          </p>
        </div>
      )}
    </div>
  );
};

const day = (iso?: string | null) => (iso ? iso.slice(0, 10) : '—');

export const AssignmentCard: React.FC<{ change: AssignmentChange; decide: Decide; busy: boolean }> = ({ change, decide, busy }) => {
  const [rejecting, setRejecting] = useState(false);
  const [due, setDue] = useState(day(change.proposed.due_date));
  const a = change.assignment;
  const pending = change.status === 'pending';
  const current = change.before?.due_date ?? a?.due_date;
  const result = change.after?.due_date ?? (change.status === 'pending' ? change.proposed.due_date : null);
  const proposedDue = day(change.proposed.due_date);

  const approve = () => {
    if (change.proposed.due_date && due && due !== proposedDue) {
      decide(change.approval_id, 'edit', { edited_args: { ...change.proposed, due_date: due } });
    } else {
      decide(change.approval_id, 'approve');
    }
  };

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-gray-500" />
            <h3 className="font-medium text-gray-900">{a?.assignment_name ?? `Assignment ${change.proposed.assignment_id}`}</h3>
            <StatusBadge status={(change.status === 'approved' || change.status === 'edited') && !change.after ? 'queued' : change.status} />
          </div>
          <p className="text-xs text-gray-500 mt-0.5">Assignment · {a?.max_points ?? '?'} points (agents can't change points)</p>
        </div>
      </div>
      {change.proposed.due_date && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="text-gray-600">Due date</span>
          <span className="px-2 py-1 rounded-md bg-red-50 text-red-900 line-through decoration-red-400 font-mono text-xs">{day(current)}</span>
          <span className="text-gray-400">→</span>
          {pending ? (
            <input type="date" value={due} onChange={(e) => setDue(e.target.value)}
              className="border border-gray-300 rounded-lg px-2 py-1 text-sm font-mono" />
          ) : (
            <span className="px-2 py-1 rounded-md bg-green-50 text-green-900 font-mono text-xs">{day(result)}</span>
          )}
          {pending && due !== proposedDue && <span className="text-xs text-blue-700">your edit (agent proposed {proposedDue})</span>}
        </div>
      )}
      {change.proposed.description != null && (
        <div className="text-sm">
          <p className="text-gray-600">New description</p>
          <p className="mt-1 bg-green-50 border border-green-100 rounded-lg px-3 py-2 text-gray-900 whitespace-pre-wrap">{change.proposed.description}</p>
        </div>
      )}
      {pending && (
        <div className="flex justify-end gap-2">
          {rejecting ? (
            <RejectBox busy={busy} onCancel={() => setRejecting(false)}
              onReject={(message) => decide(change.approval_id, 'reject', { message: message || undefined })} />
          ) : (
            <>
              <button type="button" disabled={busy || !due} onClick={approve}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-sm rounded-lg bg-green-600 text-white hover:bg-green-700 disabled:opacity-50">
                <Check className="w-4 h-4" /> {due !== proposedDue && change.proposed.due_date ? 'Save my date' : 'Approve'}
              </button>
              <button type="button" disabled={busy} onClick={() => setRejecting(true)}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-sm rounded-lg border border-red-300 text-red-700 hover:bg-red-50 disabled:opacity-50">
                <X className="w-4 h-4" /> Reject
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};

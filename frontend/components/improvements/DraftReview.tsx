import React, { useEffect, useState } from 'react';
import { Check, FileText, Loader2, X } from 'lucide-react';
import type { MaterialsRun, Revision } from '../agents/materials/materialsApi';
import { AssignmentCard, StatusBadge, revisionStatus, type Decide } from '../agents/materials/ChangeCards';
import { submitRevision } from '../agents/materials/materialsApi';
import DiffView from '../agents/materials/DiffView';
import { getRevisionDiff, type RevisionDiffResponse } from './api';

/**
 * One draft revision, reviewed here as the SECOND, separate approval (publishing the actual
 * file change) — distinct from the first approval, which only sent the misconception
 * suggestion to Materials for drafting. We fetch the before/after diff from the new
 * per-revision endpoint (api.ts's `getRevisionDiff`) instead of reading `rev.diff` directly,
 * per the brief; if that call fails (e.g. the endpoint isn't live yet in some environment),
 * we fall back to the diff already embedded on the run's Revision so the page still works.
 */
const DraftRevisionReview: React.FC<{ rev: Revision; decide: Decide; busy: boolean; onChanged: () => void; canSubmit: boolean }> = ({ rev, decide, busy, onChanged, canSubmit }) => {
  const [remoteDiff, setRemoteDiff] = useState<RevisionDiffResponse | null>(null);
  const [diffError, setDiffError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const submit = async () => {
    setSubmitting(true); setSubmitError(null);
    try {
      await submitRevision(rev.draft_file_id);
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : 'Could not submit this draft.');
    } finally {
      setSubmitting(false);
      onChanged();
    }
  };

  useEffect(() => {
    let cancelled = false;
    setRemoteDiff(null);
    setDiffError(null);
    getRevisionDiff(rev.revision_id)
      .then((d) => { if (!cancelled) setRemoteDiff(d); })
      .catch((e) => { if (!cancelled) setDiffError(e instanceof Error ? e.message : String(e)); });
    return () => { cancelled = true; };
  }, [rev.revision_id]);

  const rows = remoteDiff?.rows ?? rev.diff.rows;
  const stats = remoteDiff?.stats ?? rev.diff.stats;
  const pending = rev.approval?.status === 'pending' && rev.status === 'draft';

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-gray-500 shrink-0" />
            <h4 className="font-medium text-gray-900 truncate">{rev.title}</h4>
            <StatusBadge status={revisionStatus(rev)} />
          </div>
          <p className="text-xs text-gray-500 mt-0.5">
            {rev.base_file_name} · v{rev.base_version} → v{rev.version} · {stats.changed} changed, {stats.added} added, {stats.removed} removed line{stats.removed === 1 ? '' : 's'}
          </p>
        </div>
      </div>
      {rev.summary && <p className="text-sm text-gray-800">{rev.summary}</p>}
      {diffError && <p className="text-xs text-amber-700">Couldn't load the standalone diff ({diffError}); showing the one from this run instead.</p>}
      <DiffView rows={rows} leftLabel={`Current (v${rev.base_version})`} rightLabel={`Proposed (v${rev.version})`} />
      {submitError && <p role="alert" className="text-sm text-red-700">{submitError}</p>}
      {rev.status === 'draft' && !rev.approval && (
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-gray-600">Not submitted for publication. Submitting requests a separate approval.</p>
          <button type="button" disabled={busy || submitting || !canSubmit} onClick={submit}
            className="px-3 py-1.5 text-sm rounded-lg border border-gray-300 hover:bg-gray-50 disabled:opacity-50">
            {submitting ? 'Submitting…' : 'Submit for review'}
          </button>
        </div>
      )}
      {pending && rev.approval && (
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-gray-500">Publication approval: this changes the current file.</p>
          {!rejecting ? (
            <div className="flex gap-2">
              <button type="button" disabled={busy} onClick={() => decide(rev.approval!.approval_id, 'approve')}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-sm rounded-lg bg-green-600 text-white hover:bg-green-700 disabled:opacity-50">
                <Check className="w-4 h-4" /> Approve for publication
              </button>
              <button type="button" disabled={busy} onClick={() => setRejecting(true)}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-sm rounded-lg border border-red-300 text-red-700 hover:bg-red-50 disabled:opacity-50">
                <X className="w-4 h-4" /> Reject
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" disabled={busy}
                onClick={() => decide(rev.approval!.approval_id, 'reject', { message: window.prompt('Why? (optional, sent back to the agent)') ?? undefined })}
                className="px-3 py-1.5 text-sm rounded-lg bg-red-600 text-white hover:bg-red-700 disabled:opacity-50">
                Confirm reject
              </button>
              <button type="button" onClick={() => setRejecting(false)} className="px-3 py-1.5 text-sm rounded-lg border border-gray-300 hover:bg-gray-50">
                Cancel
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

/**
 * Everything one materials run produced: its revisions (file changes) and assignment
 * changes, each still needing the second (publication) approval. `run` is undefined while
 * still loading and null if it couldn't be fetched.
 */
const DraftRunPanel: React.FC<{ run: MaterialsRun | undefined | null; decide: Decide; busy: boolean; onChanged: () => void }> = ({ run, decide, busy, onChanged }) => {
  if (run === undefined) {
    return <p className="text-sm text-gray-500 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Drafting…</p>;
  }
  if (run === null) return <p className="text-sm text-red-700">Couldn't load this draft.</p>;
  const visibleRevisions = run.revisions.filter((r) => r.status !== 'superseded');
  if (run.status === 'running') {
    return <p className="text-sm text-gray-500 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> The materials agent is drafting a revision…</p>;
  }
  if (visibleRevisions.length === 0 && run.assignment_changes.length === 0) {
    return run.error
      ? <p role="alert" className="text-sm text-red-700 whitespace-pre-wrap">{run.error}</p>
      : <p className="text-sm text-gray-500">No file or assignment changes were drafted for this request.</p>;
  }
  return (
    <div className="space-y-3">
      {run.error && <p role="alert" className="text-sm text-red-700 whitespace-pre-wrap">{run.error}</p>}
      {visibleRevisions.map((rev) => <DraftRevisionReview key={rev.revision_id} rev={rev} decide={decide} busy={busy}
        onChanged={onChanged} canSubmit={run.status === 'done' || run.status === 'error'} />)}
      {run.assignment_changes.map((c) => <AssignmentCard key={c.approval_id} change={c} decide={decide} busy={busy} />)}
    </div>
  );
};

export default DraftRunPanel;

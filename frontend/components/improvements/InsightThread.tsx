import React, { useState } from 'react';
import { ArrowRight, Ban } from 'lucide-react';
import type { MaterialsRun } from '../agents/materials/materialsApi';
import type { Decide } from '../agents/materials/ChangeCards';
import type { Insight } from './api';
import DraftRunPanel from './DraftReview';

const STATUS_NOTE: Record<string, string> = {
  dismissed: 'Dismissed — no draft was requested.',
  resolved: 'Practice results improved; no draft needed.',
};

/**
 * One full thread: student evidence -> recurring difficulty -> suggested improvement ->
 * (once requested) draft revision -> teacher review. The insight itself is steps 1-2
 * (a `misconception_insights` row); the nested DraftRunPanel,
 * when a draft has been requested, is steps 3-4 (the SECOND, separate approval).
 */
const InsightThread: React.FC<{
  insight: Insight;
  busy: boolean;
  onDismiss: (insight: Insight) => void;
  onRequestDraft: (insight: Insight) => void;
  /** undefined = no draft requested (yet) this session; undefined-run = loading; null = failed. */
  run: MaterialsRun | undefined | null;
  draftRequested: boolean;
  decide: Decide;
  decideBusy: boolean;
  onChanged: () => void;
}> = ({ insight, busy, onDismiss, onRequestDraft, run, draftRequested, decide, decideBusy, onChanged }) => {
  const [showExamples, setShowExamples] = useState(false);
  const decided = insight.status !== 'new';
  const note = STATUS_NOTE[insight.status];

  return (
    <article className="bg-white rounded-xl border border-gray-200 p-5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-gray-900">{insight.topic}</h3>
          <p className="text-xs text-gray-500">
            {insight.evidence_count} {insight.suggestion.evidence_source === 'game_practice' ? 'practice signals' : 'questions'}
            {insight.suggestion.supporting_student_count ? ` · ${insight.suggestion.supporting_student_count} students` : ''}
          </p>
        </div>
        <span className="text-xs text-gray-500">
          {insight.suggestion.evidence_source === 'game_practice' ? 'Game practice evidence' : insight.model_used?.startsWith('offline:') ? 'Offline demo' : 'Chat analysis'}
        </span>
      </div>

      <p className="text-sm text-gray-800">{insight.suggestion.explanation}</p>
      <div className="rounded-lg bg-gray-50 p-3 space-y-1.5 text-sm">
        <p><strong>Proposed explanation to students:</strong> {insight.suggestion.explanation}</p>
        <p><strong>Proposed material change:</strong> {insight.suggestion.material_update}</p>
        {insight.suggestion.reteaching_activity && <p><strong>Reteaching activity:</strong> {insight.suggestion.reteaching_activity}</p>}
      </div>

      {insight.examples.length > 0 && (
        <div>
          <button type="button" onClick={() => setShowExamples((v) => !v)} className="text-xs text-gray-600 hover:text-gray-900 underline-offset-2 hover:underline">
            {showExamples ? 'Hide' : 'Show'} {insight.examples.length} anonymized example{insight.examples.length === 1 ? '' : 's'}
          </button>
          {showExamples && (
            <ul className="mt-2 space-y-2">
              {insight.examples.map((example, i) => (
                <li key={i} className="border-l-2 border-gray-300 pl-3 text-sm text-gray-600">{example}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {!decided ? (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <p className="text-xs text-gray-500 w-full">Approval 1 of 2 for this topic: approving the suggestion itself for drafting (not yet the file change).</p>
          <button type="button" disabled={busy} onClick={() => onRequestDraft(insight)}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-sm rounded-lg bg-black text-white hover:bg-gray-800 disabled:opacity-50">
            {busy ? 'Drafting…' : <>Approve suggestion &amp; request draft <ArrowRight className="w-3.5 h-3.5" /></>}
          </button>
          <button type="button" disabled={busy} onClick={() => onDismiss(insight)}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-sm rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50">
            <Ban className="w-3.5 h-3.5" /> Dismiss
          </button>
        </div>
      ) : note ? (
        <p className="text-sm text-gray-600">{note}</p>
      ) : null}

      {draftRequested && (
        <div className="border-t border-gray-100 pt-3 space-y-2">
          <p className="text-xs uppercase tracking-wide text-gray-500">Draft revision</p>
          <DraftRunPanel run={run} decide={decide} busy={decideBusy} onChanged={onChanged} />
        </div>
      )}
      {insight.status === 'sent_to_materials' && !draftRequested && (
        <p className="text-xs text-gray-500 border-t border-gray-100 pt-3">
          A draft was requested for this topic in an earlier session. Find it under "Other draft materials updates" below, or in the Review queue tab.
        </p>
      )}
    </article>
  );
};

export default InsightThread;

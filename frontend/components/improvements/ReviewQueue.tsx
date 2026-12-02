import React, { useCallback, useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import type { ViewState } from '../../types';
import { listReviewQueue, previewOf, reviewKindOf, targetViewOf, type ReviewKind, type ReviewQueueApproval } from './api';
import { rememberModuleSelection } from '../modules/api';

const KIND_STYLE: Record<ReviewKind, string> = {
  'Material revision': 'bg-blue-50 text-blue-800 border-blue-200',
  'Assignment change': 'bg-purple-50 text-purple-800 border-purple-200',
  'Module publication': 'bg-amber-50 text-amber-800 border-amber-200',
  'Calendar publication': 'bg-teal-50 text-teal-800 border-teal-200',
  Other: 'bg-gray-50 text-gray-700 border-gray-200',
};

const KIND_LINK_LABEL: Record<`AGENT_${string}`, string> = {
  AGENT_TEACHING_IMPROVEMENTS: 'Review here',
  AGENT_MODULES: 'Open in Modules',
  AGENT_SCHEDULER: 'Open in Calendar',
  AGENT_APPROVALS: 'Open in Approvals',
};

/**
 * Every pending approval across the class, any agent — material revisions and assignment
 * changes (decided right here, below), plus module and calendar publications (decided in
 * their own workspace; this just previews and links out). The Teaching Improvements nav
 * badge (Layout.tsx useNavBadges) counts exactly the pending rows listed here.
 */
const ReviewQueue: React.FC<{ classId: number; onNavigateView?: (view: ViewState) => void; onOpenHere: (kind: ReviewKind) => void }> = ({
  classId,
  onNavigateView,
  onOpenHere,
}) => {
  const [items, setItems] = useState<ReviewQueueApproval[]>([]);
  const [statusFilter, setStatusFilter] = useState<'pending' | ''>('pending');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback((signal?: AbortSignal) => {
    setLoading(true);
    listReviewQueue({ classId, status: statusFilter || undefined, signal })
      .then((r) => { if (!signal?.aborted) setItems(r.approvals); })
      .catch((e) => { if (!signal?.aborted) setError(e instanceof Error ? e.message : String(e)); })
      .finally(() => { if (!signal?.aborted) setLoading(false); });
  }, [classId, statusFilter]);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const go = (a: ReviewQueueApproval) => {
    const view = targetViewOf(a);
    const kind = reviewKindOf(a);
    if (view === 'AGENT_TEACHING_IMPROVEMENTS') { onOpenHere(kind); return; }
    if (view === 'AGENT_MODULES') {
      // Open that exact module in Modules (its approve-in-place review), not just the list.
      const args = (a.action_args ?? {}) as { package_id?: unknown; activity_id?: unknown };
      if (typeof args.package_id === 'number') rememberModuleSelection(classId, { packageId: args.package_id });
      else if (typeof args.activity_id === 'number') rememberModuleSelection(classId, { activityId: args.activity_id });
    }
    onNavigateView?.(view);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-gray-900">Review queue</h2>
        <div className="flex gap-2">
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as 'pending' | '')}
            className="text-sm border border-gray-300 rounded-lg px-2 py-1">
            <option value="pending">Pending</option>
            <option value="">All</option>
          </select>
          <button type="button" onClick={() => load()} className="text-sm px-3 py-1 rounded-lg border border-gray-300 hover:bg-white">
            Refresh
          </button>
        </div>
      </div>
      <p className="text-xs text-gray-500">
        Material revisions and assignment changes are decided right here. Module and calendar
        publications are decided in their own workspace — this just previews them and links over.
      </p>
      {error && <p className="text-sm text-red-700">{error}</p>}
      {!loading && items.length === 0 && <p className="text-sm text-gray-600">Nothing is waiting{statusFilter === 'pending' ? '' : ' in this filter'}.</p>}
      <ul className="space-y-2">
        {items.map((a) => {
          const kind = reviewKindOf(a);
          const view = targetViewOf(a);
          return (
            <li key={a.approval_id} className="bg-white rounded-xl border border-gray-200 p-3 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`text-xs px-2 py-0.5 rounded-md border ${KIND_STYLE[kind]}`}>{kind}</span>
                  {a.status !== 'pending' && <span className="text-xs text-gray-500">{a.status}</span>}
                  <span className="text-xs text-gray-400">{new Date(a.created_at).toLocaleString()}</span>
                </div>
                <p className="text-sm text-gray-900 mt-0.5 truncate">{previewOf(a)}</p>
              </div>
              <button type="button" onClick={() => go(a)}
                className="inline-flex items-center gap-1 text-sm px-3 py-1.5 rounded-lg border border-gray-300 hover:bg-gray-50 shrink-0">
                {KIND_LINK_LABEL[view] ?? 'Review'} <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

export default ReviewQueue;

import type { Revision } from './materialsApi';

export function revisionStatus(rev: Pick<Revision, 'status' | 'approval'>): string {
  if (rev.status !== 'draft') return rev.status;
  if (rev.approval?.status === 'rejected') return 'rejected';
  if (rev.approval?.status === 'approved' || rev.approval?.status === 'edited') return 'queued';
  return 'draft';
}

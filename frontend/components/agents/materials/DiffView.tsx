import React, { useMemo, useState } from 'react';
import type { DiffRow, DiffSide } from './materialsApi';

/**
 * Side-by-side diff of one revision: current version on the left, draft on the right.
 * Only the changed words are highlighted; long unchanged stretches collapse (click to expand).
 */
const CONTEXT = 2;

type Block = { type: 'rows'; rows: DiffRow[] } | { type: 'gap'; rows: DiffRow[]; key: number };

function blocks(rows: DiffRow[]): Block[] {
  const changed = rows.map((r) => r.kind !== 'equal');
  const keep = rows.map((_, i) => {
    for (let d = -CONTEXT; d <= CONTEXT; d++) if (changed[i + d]) return true;
    return false;
  });
  const out: Block[] = [];
  let i = 0;
  while (i < rows.length) {
    const start = i;
    const kept = keep[i];
    while (i < rows.length && keep[i] === kept) i++;
    const slice = rows.slice(start, i);
    if (kept || slice.length <= 2) out.push({ type: 'rows', rows: slice });
    else out.push({ type: 'gap', rows: slice, key: start });
  }
  return out;
}

const Side: React.FC<{ side: DiffSide | null; tone: 'old' | 'new'; kind: DiffRow['kind'] }> = ({ side, tone, kind }) => {
  if (!side) return <div className="bg-gray-50 border-gray-100" />;
  const rowBg = kind === 'equal' ? '' : tone === 'old' ? 'bg-red-50' : 'bg-green-50';
  const mark = tone === 'old' ? 'bg-red-200 text-red-950 line-through decoration-red-400' : 'bg-green-200 text-green-950';
  return (
    <div className={`flex gap-2 px-2 py-0.5 ${rowBg}`}>
      <span className="w-7 shrink-0 text-right text-gray-400 select-none tabular-nums">{side.no}</span>
      <span className="whitespace-pre-wrap break-words min-w-0">
        {side.segs.map((s, i) =>
          s.c && kind !== 'equal' ? (
            <mark key={i} className={`${mark} rounded-sm`}>{s.t}</mark>
          ) : (
            <React.Fragment key={i}>{s.t}</React.Fragment>
          ),
        )}
        {side.segs.every((s) => !s.t) && ' '}
      </span>
    </div>
  );
};

const DiffView: React.FC<{ rows: DiffRow[]; leftLabel: string; rightLabel: string }> = ({ rows, leftLabel, rightLabel }) => {
  const [open, setOpen] = useState<Set<number>>(new Set());
  const parts = useMemo(() => blocks(rows), [rows]);

  return (
    <div className="border border-gray-200 rounded-lg overflow-hidden text-xs leading-5 font-mono">
      <div className="grid grid-cols-2 bg-gray-50 border-b border-gray-200 text-gray-600 font-sans text-xs font-medium">
        <div className="px-3 py-1.5 border-r border-gray-200">{leftLabel}</div>
        <div className="px-3 py-1.5">{rightLabel}</div>
      </div>
      <div className="max-h-[28rem] overflow-auto">
        {parts.map((b, bi) =>
          b.type === 'gap' && !open.has(b.key) ? (
            <button
              key={`gap-${b.key}`}
              type="button"
              onClick={() => setOpen((s) => new Set(s).add(b.key))}
              className="w-full text-center py-1 bg-blue-50/60 text-blue-700 hover:bg-blue-50 font-sans border-y border-gray-100"
            >
              Show {b.rows.length} unchanged lines
            </button>
          ) : (
            <React.Fragment key={`rows-${bi}`}>
              {b.rows.map((r, ri) => (
                <div key={ri} className="grid grid-cols-2">
                  <div className="border-r border-gray-200">
                    <Side side={r.left} tone="old" kind={r.kind} />
                  </div>
                  <Side side={r.right} tone="new" kind={r.kind} />
                </div>
              ))}
            </React.Fragment>
          ),
        )}
      </div>
    </div>
  );
};

export default DiffView;

import React, { useEffect, useMemo, useState } from 'react';
import { DOC_TYPE_LABELS, LibraryFile, listFiles, listUnits, UnitSummary } from './libraryApi';

const ALL = '__all__';
const NO_UNIT = '__none__';

export interface LibraryFilePickerProps {
  classId: number;
  /** Controlled selection (file_ids). */
  value: number[];
  onChange: (fileIds: number[]) => void;
  /** Cap how many files can be picked at once (e.g. a module's source materials). Omit for no limit. */
  max?: number;
  /** Only offer files already filed (skip "needs review"/drafts). Default true. */
  filedOnly?: boolean;
}

/**
 * Reusable "pick specific files from the Library" widget — a checkbox list over the same
 * listFiles/listUnits calls LibraryPanel uses, factored out so other workspaces (e.g. a
 * Modules workspace letting teachers choose source materials) can embed file selection
 * without duplicating or browsing the full Library panel. Selection-only: no upload, review,
 * or search UI here — open the Library tab itself for those.
 *
 * TODO(nav-consolidation): Modules workspace should import this to let teachers pick a
 * module's source files instead of re-implementing a file list. Link back to the Library
 * workspace (by class + file_id) for anything beyond picking, e.g. viewing/relabeling a file.
 */
const LibraryFilePicker: React.FC<LibraryFilePickerProps> = ({ classId, value, onChange, max, filedOnly = true }) => {
  const [files, setFiles] = useState<LibraryFile[]>([]);
  const [units, setUnits] = useState<UnitSummary[]>([]);
  const [unitFilter, setUnitFilter] = useState<string>(ALL);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([listFiles(classId), listUnits(classId)])
      .then(([f, u]) => {
        if (cancelled) return;
        setFiles(filedOnly ? f.files.filter((file) => file.status === 'filed') : f.files);
        setUnits(u.units);
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : String(e)));
    return () => { cancelled = true; };
  }, [classId, filedOnly]);

  const shown = useMemo(
    () => files.filter((f) => unitFilter === ALL || (unitFilter === NO_UNIT ? !f.unit : f.unit === unitFilter)),
    [files, unitFilter],
  );
  const selected = new Set(value);
  const atMax = max != null && value.length >= max;

  const toggle = (fileId: number) => {
    if (selected.has(fileId)) {
      onChange(value.filter((id) => id !== fileId));
    } else if (!atMax) {
      onChange([...value, fileId]);
    }
  };

  return (
    <div className="space-y-2">
      {error && <p className="text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Filter by unit"
          value={unitFilter}
          onChange={(e) => setUnitFilter(e.target.value)}
          className="text-sm border border-gray-300 rounded-lg px-2 py-1"
        >
          <option value={ALL}>All units</option>
          {units.map((u) => (
            <option key={u.unit ?? NO_UNIT} value={u.unit ?? NO_UNIT}>{u.unit ?? 'Whole course'}</option>
          ))}
        </select>
        <span className="text-xs text-gray-500">
          {value.length} selected{max != null ? ` of ${max}` : ''}
        </span>
      </div>
      {shown.length === 0 ? (
        <p className="text-sm text-gray-600 py-4 text-center">No files here yet.</p>
      ) : (
        <ul className="divide-y divide-gray-100 border border-gray-200 rounded-lg max-h-72 overflow-y-auto">
          {shown.map((f) => {
            const checked = selected.has(f.file_id);
            return (
              <li key={f.file_id}>
                <label className={`w-full flex items-center gap-3 px-3 py-2 cursor-pointer hover:bg-gray-50 ${
                  !checked && atMax ? 'opacity-50 cursor-not-allowed' : ''}`}>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={!checked && atMax}
                    onChange={() => toggle(f.file_id)}
                  />
                  <span className="text-xs px-2 py-0.5 rounded-md border border-gray-200 bg-gray-50 text-gray-700 shrink-0 w-28 text-center">
                    {DOC_TYPE_LABELS[f.doc_type ?? 'other'] ?? f.doc_type}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-gray-900 truncate">{f.title || f.original_name}</span>
                    <span className="block text-xs text-gray-500 truncate">
                      {f.original_name}{f.unit ? ` · ${f.unit}` : ''}
                    </span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

export default LibraryFilePicker;

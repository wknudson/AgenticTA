import React, { useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { DOC_TYPE_LABELS, listFiles, listUnits, type LibraryFile, type UnitSummary } from '../agents/library/libraryApi';

const ALL = '__all__';
const NO_UNIT = '__none__';

interface Props {
  classId: number;
  /** Selected Library file ids (specific files, not a whole unit). */
  selected: number[];
  onChange: (ids: number[]) => void;
  /** Cap how many files can be picked at once (undefined = no cap). */
  maxFiles?: number;
}

/**
 * Pick specific Library files as a module's source materials (rather than only a whole unit).
 * Adapted from the file list in components/agents/LibraryPanel.tsx: same unit sidebar and type
 * chips, but each row is a checkbox instead of "open this file".
 */
const FilePicker: React.FC<Props> = ({ classId, selected, onChange, maxFiles }) => {
  const [files, setFiles] = useState<LibraryFile[]>([]);
  const [units, setUnits] = useState<UnitSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [unitFilter, setUnitFilter] = useState<string>(ALL);
  const [typeFilter, setTypeFilter] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    Promise.all([listFiles(classId), listUnits(classId)])
      .then(([f, u]) => {
        if (cancelled) return;
        setFiles(f.files);
        setUnits(u.units);
      })
      .catch((e) => { if (!cancelled) setError(e instanceof Error ? e.message : String(e)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [classId]);

  const shown = useMemo(
    () => files.filter((f) =>
      (unitFilter === ALL || (unitFilter === NO_UNIT ? !f.unit : f.unit === unitFilter))
      && (!typeFilter || (f.doc_type ?? 'other') === typeFilter)),
    [files, unitFilter, typeFilter],
  );
  const typesInView = useMemo(() => Array.from(new Set(
    files.filter((f) => unitFilter === ALL || (unitFilter === NO_UNIT ? !f.unit : f.unit === unitFilter))
      .map((f) => f.doc_type ?? 'other'),
  )).sort(), [files, unitFilter]);

  const toggle = (fileId: number) => {
    if (selected.includes(fileId)) {
      onChange(selected.filter((id) => id !== fileId));
      return;
    }
    if (maxFiles && selected.length >= maxFiles) return;
    onChange([...selected, fileId]);
  };

  const selectAllShown = () => {
    const ids = shown.map((f) => f.file_id);
    const capped = maxFiles ? ids.slice(0, maxFiles) : ids;
    onChange(Array.from(new Set([...selected, ...capped])).slice(0, maxFiles ?? undefined));
  };
  const clearShown = () => onChange(selected.filter((id) => !shown.some((f) => f.file_id === id)));

  if (loading) {
    return <p className="text-sm text-gray-500 inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Loading your Library…</p>;
  }
  if (error) return <p role="alert" className="text-sm text-red-700">Couldn't load the Library: {error}</p>;
  if (files.length === 0) {
    return <p className="text-sm text-gray-600 rounded-lg bg-gray-50 border border-gray-200 p-3">No files in the Library yet. File some materials first, then come back.</p>;
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          <button type="button" onClick={() => setUnitFilter(ALL)}
            className={`text-xs px-2.5 py-1 rounded-full border ${unitFilter === ALL ? 'bg-black text-white border-black' : 'border-gray-300 text-gray-700 hover:bg-gray-50'}`}>
            All files
          </button>
          {units.map((u) => (
            <button key={u.unit ?? NO_UNIT} type="button" onClick={() => { setUnitFilter(u.unit ?? NO_UNIT); setTypeFilter(null); }}
              className={`text-xs px-2.5 py-1 rounded-full border ${unitFilter === (u.unit ?? NO_UNIT) ? 'bg-black text-white border-black' : 'border-gray-300 text-gray-700 hover:bg-gray-50'}`}>
              {u.unit ?? 'Whole course'} ({u.total})
            </button>
          ))}
        </div>
        <div className="flex gap-2 text-xs">
          <button type="button" onClick={selectAllShown} className="underline text-gray-700 hover:text-black">Select all shown</button>
          <button type="button" onClick={clearShown} className="underline text-gray-700 hover:text-black">Clear shown</button>
        </div>
      </div>
      {typesInView.length > 1 && (
        <div className="flex flex-wrap gap-1">
          {typesInView.map((t) => (
            <button key={t} type="button" onClick={() => setTypeFilter(typeFilter === t ? null : t)}
              className={`text-xs px-2 py-1 rounded-full border ${typeFilter === t ? 'bg-black text-white border-black' : 'border-gray-300 text-gray-700 hover:bg-gray-50'}`}>
              {DOC_TYPE_LABELS[t] ?? t}
            </button>
          ))}
        </div>
      )}
      <ul className="divide-y divide-gray-100 border border-gray-200 rounded-lg max-h-80 overflow-y-auto">
        {shown.length === 0 && <li className="px-3 py-6 text-sm text-gray-500 text-center">Nothing here.</li>}
        {shown.map((f) => {
          const checked = selected.includes(f.file_id);
          const disabled = !checked && !!maxFiles && selected.length >= maxFiles;
          return (
            <li key={f.file_id}>
              <label className={`flex items-center gap-3 px-3 py-2 ${disabled ? 'opacity-50' : 'hover:bg-gray-50 cursor-pointer'}`}>
                <input type="checkbox" checked={checked} disabled={disabled} onChange={() => toggle(f.file_id)}
                  className="h-4 w-4 shrink-0 accent-gray-900" />
                <span className="text-xs px-2 py-0.5 rounded-md border border-gray-200 bg-gray-50 text-gray-700 shrink-0 w-28 text-center">
                  {DOC_TYPE_LABELS[f.doc_type ?? 'other'] ?? f.doc_type}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm text-gray-900 truncate">{f.title || f.original_name}</span>
                  <span className="block text-xs text-gray-500 truncate">{f.original_name}{f.unit ? ` · ${f.unit}` : ''}</span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-gray-500">
        {selected.length} file{selected.length === 1 ? '' : 's'} selected{maxFiles ? ` (up to ${maxFiles})` : ''}.
      </p>
    </div>
  );
};

export default FilePicker;

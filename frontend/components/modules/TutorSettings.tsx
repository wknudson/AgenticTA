import React from 'react';
import type { TutorMode } from './api';

export interface TutorSettingsValue {
  tutorMode: TutorMode;
  revealAfter: number;
  learningGoal: string;
  courseContext: string;
}

interface Props {
  value: TutorSettingsValue;
  onChange: (value: TutorSettingsValue) => void;
  disabled?: boolean;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(n) ? Math.round(n) : lo));
const textarea = 'mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gray-400';

/**
 * Tutor settings for one module: exactly the two named modes mapped onto the existing backend
 * tutor_mode values (hints_only / answer_after_tries; the backend values are unchanged, only the
 * labels are new), plus exactly two more free-text fields (learning goal, course context). This
 * is the one place in the Modules workspace that edits tutor_mode/tutor_reveal_after; the reused
 * games/check-in editor below hides its own copies of those two fields
 * (see PackageEditor's hideTutorAndThreshold prop) to avoid two controls for the same setting.
 */
const TutorSettings: React.FC<Props> = ({ value, onChange, disabled }) => {
  const set = (patch: Partial<TutorSettingsValue>) => onChange({ ...value, ...patch });

  return (
    <div className="space-y-5">
      <fieldset disabled={disabled}>
        <legend className="text-sm font-medium text-gray-700">When a student is stuck, the tutor gives…</legend>
        <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
          <label className={`rounded-xl border p-3 cursor-pointer ${value.tutorMode === 'hints_only' ? 'border-gray-900 ring-1 ring-gray-900' : 'border-gray-200 hover:border-gray-400'}`}>
            <span className="flex items-center gap-2 text-sm font-medium text-gray-900">
              <input type="radio" name="module_tutor_mode" checked={value.tutorMode === 'hints_only'}
                onChange={() => set({ tutorMode: 'hints_only' })} />
              Guided hints
            </span>
            <span className="mt-1 block text-xs text-gray-600">
              Asks questions and gives progressively more useful hints. Never reveals the answer.
            </span>
          </label>
          <label className={`rounded-xl border p-3 cursor-pointer ${value.tutorMode === 'answer_after_tries' ? 'border-gray-900 ring-1 ring-gray-900' : 'border-gray-200 hover:border-gray-400'}`}>
            <span className="flex items-center gap-2 text-sm font-medium text-gray-900">
              <input type="radio" name="module_tutor_mode" checked={value.tutorMode === 'answer_after_tries'}
                onChange={() => set({ tutorMode: 'answer_after_tries' })} />
              More direct support
            </span>
            <span className="mt-1 flex items-center gap-2 text-xs text-gray-600">
              Stronger explanations; the answer is allowed after
              <input type="number" min={1} max={10} value={value.revealAfter}
                aria-label="Genuine attempts before the tutor gives the answer"
                disabled={disabled || value.tutorMode !== 'answer_after_tries'}
                onChange={(e) => set({ revealAfter: clamp(Number(e.target.value), 1, 10) })}
                className="w-14 rounded border border-gray-300 px-2 py-0.5 text-sm disabled:bg-gray-100" />
              genuine attempts, then the student explains it back.
            </span>
          </label>
        </div>
      </fieldset>

      <label className="block text-sm font-medium text-gray-700">Learning goal
        <span className="block text-xs font-normal text-gray-500 mt-0.5">What students should be able to do after this module.</span>
        <textarea rows={2} className={textarea} value={value.learningGoal} maxLength={2000} disabled={disabled}
          placeholder="e.g. Explain how osmosis moves water across a cell membrane and predict which way water will move."
          onChange={(e) => set({ learningGoal: e.target.value })} />
      </label>

      <label className="block text-sm font-medium text-gray-700">Course context / instructions to the tutor
        <span className="block text-xs font-normal text-gray-500 mt-0.5">Anything the tutor should know or keep in mind while helping students with this module.</span>
        <textarea rows={3} className={textarea} value={value.courseContext} maxLength={4000} disabled={disabled}
          placeholder="e.g. We haven't covered active transport yet, so don't assume students know that term."
          onChange={(e) => set({ courseContext: e.target.value })} />
      </label>
    </div>
  );
};

export default TutorSettings;

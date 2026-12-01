import React from 'react';
import AgentPanelShell from './AgentPanelShell';
import type { AgentPanelProps } from './registry';

/**
 * Materials update.  Owner: Teammate C.
 * TODO(Teammate C): instruction box -> POST /agents/materials/run, show the agent's todo
 * plan as it works, and a side-by-side diff view for each revision (the approve/reject
 * itself already works in the Approvals tab).  Run the Library demo first so there is
 * a document to revise.  Replace the "coming soon" card below when that UI lands.
 */
const STEPS = [
  {
    title: 'Tell it what to change',
    text: 'Write an instruction in plain language, like "Add two worked examples to the fractions handout" or "Update the dates for the spring term".',
  },
  {
    title: 'See its plan',
    text: 'The agent finds the right files in your Library and lists the steps it will take before it changes anything.',
  },
  {
    title: 'Review every change',
    text: 'Each revised document appears side by side with the original, so you can see exactly what changed.',
  },
  {
    title: 'You decide',
    text: 'Nothing is updated until you approve it in the Approvals tab. You can also reject a change and say why.',
  },
];

const MaterialsPanel: React.FC<AgentPanelProps> = ({ classId }) => (
  <AgentPanelShell agent="materials" classId={classId}>
    <div className="bg-white rounded-xl border border-gray-200 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-medium text-gray-900">Updating materials from this page</h2>
        <span className="text-xs px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800">Coming soon</span>
      </div>
      <p className="text-sm text-gray-600 mt-1">
        This page is still being built. When it is ready, here is how it will work:
      </p>
      <ol className="mt-4 grid gap-3 sm:grid-cols-2">
        {STEPS.map((s, i) => (
          <li key={s.title} className="flex gap-3 rounded-lg border border-gray-100 bg-gray-50 p-3">
            <span className="flex-none w-6 h-6 rounded-full bg-white border border-gray-200 text-xs font-medium text-gray-700 flex items-center justify-center">
              {i + 1}
            </span>
            <div>
              <p className="text-sm font-medium text-gray-900">{s.title}</p>
              <p className="text-sm text-gray-600 mt-0.5">{s.text}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  </AgentPanelShell>
);

export default MaterialsPanel;

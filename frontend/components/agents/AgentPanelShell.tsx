import React, { useEffect, useState } from 'react';
import { AgentInfo, AgentModel, getAgentsHealth, runAgentDemo, RunResult } from '../../services/agentsApi';

/** Teacher-facing name and one-sentence description for each agent, keyed by agent name. */
export const AGENT_INTROS: Record<string, { title: string; blurb: string }> = {
  filing: {
    title: 'Library',
    blurb: 'Sorts your course files into units and topics so the other agents can find the right material.',
  },
  scheduler: {
    title: 'Calendar',
    blurb: 'Drafts your class calendar from your materials and dates, and publishes it to students once you approve.',
  },
  games: {
    title: 'Check-ins',
    blurb: 'Builds short study games and check-ins for each unit so students can practise before class.',
  },
  tutor: {
    title: 'Check-ins',
    blurb: 'Answers student questions about the course, grounded in your own materials.',
  },
  misconceptions: {
    title: 'Insights',
    blurb: 'Reads student work to find shared misconceptions and turns them into a briefing for your next class.',
  },
  materials: {
    title: 'Materials',
    blurb: 'Revises your course materials from a plain-language instruction, showing every change for your approval.',
  },
};

interface Props {
  agent: string;
  classId: number;
  /** Overrides the friendly title (default: from AGENT_INTROS, then the service's title). */
  title?: string;
  /** Overrides the one-sentence "what this agent does" line (default: from AGENT_INTROS). */
  blurb?: string;
  /** Called after the demo/run finishes so the panel can refresh its own data. */
  onRunComplete?: () => void;
  /** Demo button text (default "Try a demo"). */
  demoLabel?: string;
  /** Turn the demo's JSON result into one friendly line instead of showing raw JSON. */
  summarizeResult?: (result: RunResult) => string;
  demoQuery?: string;
  demoDisabled?: boolean;
  children?: React.ReactNode;
}

/**
 * Common header for every agent panel: a friendly title, one sentence on what the agent
 * does, the models it uses, and a demo button.  Technical details (LangSmith project,
 * raw demo output) sit behind a "Details" toggle.  Panels put their own UI in `children`.
 */
const AgentPanelShell: React.FC<Props> = ({ agent, classId, title, blurb, onRunComplete, demoLabel, summarizeResult, demoQuery, demoDisabled, children }) => {
  const [info, setInfo] = useState<AgentInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<RunResult | null>(null);
  const [showDetails, setShowDetails] = useState(false);

  useEffect(() => {
    getAgentsHealth()
      .then((h) => setInfo(h.agents.find((a) => a.name === agent) ?? null))
      .catch((e) => setError(e instanceof Error ? e.message : 'Unable to reach the agents service. Start everything with `npm run dev`.'));
  }, [agent]);

  const runDemo = async () => {
    setRunning(true);
    setResult(null);
    setError(null);
    try {
      setResult(await runAgentDemo(agent, classId, demoQuery));
      onRunComplete?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRunning(false);
    }
  };

  const intro = AGENT_INTROS[agent];
  const heading = title ?? intro?.title ?? info?.title ?? agent;
  const description = blurb ?? intro?.blurb;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-4">
      <div className="bg-white rounded-xl border border-gray-200 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-semibold text-gray-900">{heading}</h1>
            {description && <p className="text-sm text-gray-600 mt-1 max-w-2xl">{description}</p>}
          </div>
          <button
            type="button"
            onClick={runDemo}
            disabled={running || (!!error && !info) || !!demoDisabled}
            className="px-4 py-2 text-sm font-medium rounded-lg bg-black text-white hover:bg-gray-800 disabled:opacity-50"
          >
            {running ? 'Running…' : demoLabel ?? 'Try a demo'}
          </button>
        </div>
        {info && (
          <div className="flex flex-wrap items-center gap-1.5 mt-3 text-[11px] text-gray-500">
            {(Object.entries(info.models) as [string, AgentModel][]).map(([role, m]) => (
              <span
                key={role}
                className={`px-1.5 py-0.5 rounded border ${m.key_set ? 'border-gray-200 bg-gray-50' : 'border-amber-200 bg-amber-50 text-amber-800'}`}
                title={m.key_set ? `${role}: API key found` : `${role}: no API key in .env; the demo still works offline`}
              >
                {m.model}
              </span>
            ))}
          </div>
        )}
        {error && <p className="mt-3 text-sm text-red-700">{error}</p>}
        {result && summarizeResult && <p className="mt-3 text-sm text-gray-800">{summarizeResult(result)}</p>}
        {result && !summarizeResult && (
          <p className="mt-3 text-sm text-gray-800">Demo finished. Open Details for the full output.</p>
        )}
        {result && (result as { status?: string }).status === 'waiting_for_approval' && (
          <p className="mt-2 text-sm text-gray-700">Waiting for your approval. Open the Approvals tab to decide.</p>
        )}
        {(info || result) && (
          <div className="mt-3">
            <button
              type="button"
              onClick={() => setShowDetails((s) => !s)}
              aria-expanded={showDetails}
              className="text-xs text-gray-500 hover:text-gray-800 underline underline-offset-2"
            >
              {showDetails ? 'Hide details' : 'Details'}
            </button>
            {showDetails && (
              <div className="mt-2 space-y-2 text-xs text-gray-600">
                {info && (
                  <div className="flex flex-wrap gap-1.5">
                    {(Object.entries(info.models) as [string, AgentModel][]).map(([role, m]) => (
                      <span key={role} className="px-1.5 py-0.5 rounded border border-gray-200 bg-gray-50">
                        {role}: {m.provider}/{m.model}
                      </span>
                    ))}
                    <span className="px-1.5 py-0.5 rounded border border-gray-200 bg-gray-50">
                      LangSmith: {info.langsmith_project}
                    </span>
                  </div>
                )}
                {result && (
                  <pre className="bg-gray-50 border border-gray-200 rounded-lg p-3 overflow-x-auto">
                    {JSON.stringify(result, null, 2)}
                  </pre>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      {children}
    </div>
  );
};

export default AgentPanelShell;

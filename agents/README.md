# Agents service

FastAPI + LangChain v1 (`create_agent`, middleware) + LangGraph, traced in LangSmith. It shares one SQLite file with the Express app (`data/agenticta.sqlite`).

```
agents/
  config.yaml                 provider + model per agent role (the shared, committed choice)
  .vscode/                    Python debug configs + test settings (open ../AgenticTA.code-workspace)
  app/main.py                 mounts every agent at /agents/<name>, plus /agents/health and /agents/approvals
  app/shared/                 the ONLY way agents talk to each other
    settings.py               project .env + per-agent .env loading (keys never leak between agents)
    library.py                search / get_file / list_files over filed documents   (owner: Will)
    approvals.py              the Approvals inbox                                     (shared)
    hitl.py                   HitlRunner: run a graph, turn HITL pauses into inbox rows, resume on decision
    guardrails.py             hard blocks (grades, deletes, outbound messages) + deterministic checks + who approves what
    llm.py                    get_model(agent, role); pass script=[...] for an offline scripted model
    tracing.py                agent_trace(agent): one LangSmith project per agent
    db.py, schema.sql         shared tables (library, approvals, agent_runs)
  app/agents/<name>/          one folder per agent; README (owner, scope, "done when"),
                              .env.example (that agent's keys), .env (yours, gitignored)
  tests/test_skeleton.py      every offline demo end to end + guardrails
  tests/test_env.py           per-agent .env scoping, fallback and overrides
```

## Settings and keys

- **Project `.env`** (repo root): LangSmith, app settings, and the Express OpenAI key. It's loaded into the process environment.
- **Agent `.env`** (`app/agents/<name>/.env`): that agent's model keys. It's *not* loaded into the environment, so two agents can use different keys for the same provider. `get_model()` passes the key to the model explicitly.
- **Lookup order:** the agent `.env`, then the project `.env`.
- **Personal overrides** in an agent `.env`: `MODEL_<ROLE>=provider:model`, `LANGSMITH_PROJECT=...`, `OLLAMA_BASE_URL=...`.
- **When you add a model role** to `config.yaml`, add its key to that agent's `.env.example` so teammates know.

## Using the shared Ollama model without the homelab mesh

The `misconceptions`, `materials`, and `games` agents (and anyone else who sets
`MODEL_*=ollama:...`) talk to a shared Ollama instance (`qwen2.5:7b`) running on a homelab
box. Most teammates are **not** on that homelab's WireGuard mesh, so `.env.example`
defaults `OLLAMA_BASE_URL` to the public path: a Cloudflare Tunnel in front of a small
auth proxy, gated by a shared secret so it isn't wide open. `npm run setup` copies this
default into your own agent `.env` (gitignored, never commit real values) — just fill in
the key:

```
OLLAMA_BASE_URL=https://<team-tunnel-host>   # ask a teammate; not kept in the repo
OLLAMA_API_KEY=<ask a teammate for the current shared key>
```

If you *are* on the homelab's WireGuard mesh (currently just the project owner), use the
direct, lower-latency path instead — no key needed since there's no proxy in front of it
on that path — by overriding in your own `.env`:

```
OLLAMA_BASE_URL=http://<homelab-mesh-address>:11434
OLLAMA_API_KEY=
```

`OLLAMA_API_KEY` is sent as `Authorization: Bearer <key>` on every request to
`OLLAMA_BASE_URL` (see `get_model()` in `app/shared/llm.py`); it's a no-op if unset, so this
doesn't change anything for teammates already on the mesh. Requests without the key get a
401 from the proxy in front of the homelab box, and only read/inference endpoints
(`/api/generate`, `/api/chat`, `/api/embeddings`, `/api/tags`, `/api/show`) are reachable
through it — the model-management endpoints are blocked even with a valid key.

## How the pieces differ (on purpose)

| Agent | Built with | Shows |
|---|---|---|
| filing | plain functions + `@traceable` | not everything needs an agent (Phase 1) |
| scheduler | `create_agent` + HITL middleware | LLM reasons, deterministic tools compute |
| materials | `create_agent` + TodoList / Summarization / HITL | planning vs execution, multi-model |
| games | hand-built `StateGraph` + `interrupt()` | graph engineering, independent reviewer |
| misconceptions | pipeline on a local model | privacy-driven model choice |
| tutor | `create_agent`, read-only tools | an agent that is deliberately not allowed to act |

## Rules every agent follows

1. **Anything students see, or any change to dates or points, goes through approval.** For `create_agent`, put the tool in `HumanInTheLoopMiddleware(interrupt_on=...)`. For a StateGraph, call `interrupt(hitl_request([...]))`. Either way, run it through `HitlRunner` and the Approvals tab handles the rest.
2. **No tool may change grades, delete anything or send anything outside the app.** `assert_safe_toolset` + `BlockedActionsMiddleware` enforce this.
3. **Read other agents' data only through `app/shared`.** Don't import another agent's package.
4. **Keep an offline demo working** (`/demo` with a scripted model or canned data), so anyone can click through without keys and the tests stay green.
5. **New tables go in your agent's `schema.sql`** (`CREATE TABLE IF NOT EXISTS`). They're applied on startup.

## Commands (from the repo root)

```bash
npm run dev:agents      # just this service, http://localhost:8000/docs
npm run test:agents     # pytest
```

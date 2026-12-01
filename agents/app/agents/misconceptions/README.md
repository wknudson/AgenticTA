# Misconception and materials update agent: owner Merrick

**What it does:** reads stored tutor chats (`student_chat_messages`), groups recurring misunderstandings, and recommends a focused class-material update plus a reteaching activity.

**Kind of system:** private analysis workflow with a teacher-approved handoff. Pipeline: load → **redact** → cluster → recommend → teacher approves → materials agent drafts a revision → teacher approves the actual revision.

**Models:** a **local Ollama model** (`qwen2.5:7b` by default) analyzes student chats. An optional
configured cloud baseline can be explicitly enabled for synthetic evaluations only; its
live quality and costs have not yet been measured. Keep the chat-analysis role on Ollama.

**Controls:**
- Deterministic redaction (emails, phone numbers, enrolled students' names) runs **before** any model sees the text, and there's a test for it.
- Analysis is read-only. The teacher must approve a recommendation before it is sent to Materials.
- Materials creates a draft revision; a second teacher approval is required before that revision changes the class library.

## Files you own
`agents/app/agents/misconceptions/*`, `frontend/components/agents/InsightsPanel.tsx`

## Setup
Install [Ollama](https://ollama.com), then `ollama pull qwen2.5:7b` (or change the model in
`agents/config.yaml`). It was already installed on the development machine. Per-agent
`MODEL_LOCAL` overrides take precedence; restart the agents service after configuration changes.

## Implemented
- Chat loading is bounded to the 100 most recent user messages. Emails, phone numbers, and enrolled student names are scrubbed before clustering; database and student identifiers are replaced with run-local IDs.
- Teachers can manually analyze course-wide chats, or select one assignment for a focused analysis after its due date. Both modes are teacher-started; neither is an automatic background job. Course-wide analysis covers up to the 100 most recent tutor questions across assignments.
- Recommendations require at least three related questions from at least two students. We hold weaker patterns back and tell the teacher more chat evidence is needed. Student identifiers stay out of model input; evidence cards show the aggregate number of students and anonymized example snippets.
- The local and baseline clustering roles share the same structured output validation. Model calls run with LangSmith tracing disabled; only aggregate counts and elapsed time are traced afterward.
- Clustering assigns every run-local question ID to exactly one numbered group. The output
  schema fixes the input keys; missing keys, invented keys, and invalid group numbers are
  rejected, with one retry before any insight is saved. Each recommendation receives only
  its own group's questions. A small deterministic filter excludes standalone English
  greetings and thanks, while retaining greetings followed by a learning question.
- Teachers can also select **Analyze course game practice** without a model or API key.
  Game signals require at least three latest incorrect/review outcomes from at least two
  learners, representing at least half of that concept's responses. Flashcard evidence is
  labeled self-reported. Replays replace previous outcomes; improved results resolve pending
  signals. Course sets are included only in course analysis, not an unrelated assignment.
- Agent endpoints validate signed Express sessions, class ownership, and approval authority.
  Model tool calls and approved resource IDs are also restricted to the run's class.
- The `/insights` endpoint returns stored redacted examples and structured recommendations. The teacher panel offers anonymized examples, the proposed material edit, and a reteaching activity.
- Clicking **Approve suggestion & draft update** is the teacher's approval to start a materials draft. The `/insights/{id}/draft` endpoint sends only the topic and recommendation to the materials agent, records the insight as sent, and relies on the materials agent's separate approval before any file changes are applied.
- Offline demo groups synthetic examples with keyword rules and labels them as a demonstration, not model inference.
- `python -m app.agents.misconceptions.evaluate --offline` scores the synthetic fixture without model calls. Add `--baseline` for local-versus-Haiku evaluation on synthetic text only; its output reports pair precision, recall, F1, and latency. Provider cost is not yet measured.

### Check-in briefing (flipped classroom, `briefing.py`)
- `GET /checkins`, `GET /briefing`, `POST|PUT /briefing/warmup` (contract in `docs/flipped-classroom-plan.md`). Roster stages, hardest questions (`checkin_item_status`) and most-missed game cards (`game_item_progress`) are plain SQL over enrolled students only; per-student struggles use `app.shared.checkin.learning_signals`.
- Check-in assignments (`mode = 'checkin'`) can be analyzed **before** their due date; graded assignments still wait for it.
- Check-in tutor chats are grouped into one transcript per student per `question_id` (oldest message first) with the check-in question as `about` context. Chats without a `question_id` are unchanged.
- Warm-up: the `local` model when it's reachable (Ollama down, bad JSON or any error falls back), otherwise a deterministic one: the 2 hardest questions on the board and a 2-sentence reteach from the hardest question's rubric/right answer plus the top misconception. Stored in `briefing_warmups`; the teacher's edit sets `edited = 1`. Tests: `tests/test_briefing.py`.

### Local fixture run (2026-11-19)

One run with the configured `ollama:phi3` model took 27.227 seconds and scored pair precision 1.000, recall 0.667, and F1 0.800 on the six-question synthetic fixture. This is a single local result, not a general quality claim. LangSmith upload was blocked by the current network sandbox, so this run is not visible in the LangSmith project.

## Verification

### Local evaluation, 2026-11-25

With the revised grouping format, `ollama:phi3` scored precision 1.000, recall 0.667,
F1 0.800 in 69.191 seconds on the six-question biology/fractions sample. On the separate
seven-message algebra/greeting sample it scored precision 1.000, recall 0.333, F1 0.500
in 62.355 seconds. No learning questions were dropped and the standalone greeting was
excluded, but the algebra recommendations included an incorrect explanation of negative
signs. **Phi-3 is not validated for unattended use.** Pair grouping scores do not measure
factual correctness. Both runs used local inference and no paid provider calls.

The same final pipeline with the installed `ollama:qwen2.5:7b` model scored precision,
recall, and F1 **1.000 on both samples**, taking 119.838 seconds and 63.850 seconds
respectively. It retained every learning question, excluded the standalone greeting,
and correctly explained the negative-sign example. This evidence supports switching
the local default to Qwen; these two small samples do not establish general accuracy.
Teachers still review recommendations before any materials change. No cloud baseline
or paid game-generation provider was exercised.

`npm run test:agents` covers privacy, assignment deadlines, minimum evidence, authorization,
class scoping, output validation, and approval handoffs. `npm run test:games` includes a real
Express/Python integration using temporary data. No live provider credentials are needed.
The UI has not been verified through browser control at the user's request.

Run `python -m app.agents.misconceptions.evaluate` for the six-question biology/fractions
sample, or add `--heldout` for a separate seven-message algebra/greeting sample. These are
small synthetic evaluations, not evidence of accuracy on real student data. The structured
pipeline may make one recommendation call per group, so large inputs take longer.

Still requires model access: a live cloud baseline and measured token usage/cost, and a
teacher-reviewed evaluation on representative course questions. Offline keyword demos do
not measure model quality.

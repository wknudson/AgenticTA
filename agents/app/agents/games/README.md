# Study games

## Product goal

Give students short, low-stakes practice with familiar study formats. Use item-level
results to help teachers spot concepts that may need reteaching, with teacher control
over generated content and publication.

## Current starting point

- The LangGraph workflow retrieves course-library chunks, generates structured items with
  source citations, and has a separate configured model review each item for support and clarity.
- Evidence quotes are checked against the cited chunk. When review still rejects items after
  bounded retries, direct approval is disabled; a teacher must edit the set or reject it.
- The teacher panel exposes model generation only when both configured roles report ready;
  manual authoring stays available offline.
- `POST /agents/games/demo?class_id=1` runs the offline workflow with canned cards.
- `POST /agents/games/activities/offline` accepts teacher-authored practice sets and sends
  them through the same approval step without model/API calls.
- The Study games teacher panel can create those offline drafts and preview activities.
- The assignment page lists published class practice sets from the authenticated student API.
- Students can play flashcards, matching pairs, and fill-in-the-blank. The signed token
  supplies the student identity; game results are formative and do not affect grades.
- Matching supports drag and drop, click/tap, and keyboard selection. Stale drag payloads
  from another activity or card are rejected. Replay clears the previous answers.
- Scored answers are checked by the server; flashcards use explicitly labeled self-ratings.
- Authoring, approval, downloads, and teacher insight routes verify signed sessions and
  class ownership. Python checks the Express session via `AGENTICTA_AUTH_URL` (default
  `http://127.0.0.1:3001`). Run both services and sign in again after updating.

## Practice evidence

Teachers can add a concept label to each manual item, then select **Analyze course game
practice** in Insights. This deterministic analysis makes no model calls. A review signal
requires at least three latest incorrect/review outcomes across at least two students,
with at least half of the concept's outcomes indicating difficulty. Replays update the
same student/item outcome; repeated clicks do not multiply evidence. Improved results
resolve a pending signal. These suggest topics to review, not diagnosed misconceptions.
Flashcard-only signals explicitly describe self-reported requests for more practice.

Course analysis includes all published course sets. Assignment-specific analysis includes
only sets explicitly linked to that assignment; the current manual UI creates course sets.
Only correctness/self-rating is stored; submitted free-text answers are not retained.

## Verification without browser control

- `npm run typecheck` and `npm run build`
- `npm run test:games`: grading, enrollment, aggregate access, drag payload validation,
  and a real Express-to-Python publish/play/analysis flow on a temporary database.
- `npm run test:agents`: agent workflows, approval edits, authentication, tool class scope,
  privacy, and evidence thresholds. Tests use isolated data and fake providers.

## Build plan

1. **Offline MVP:** complete the teacher draft flow, approval, and student player for
   flashcards, matching, and fill-in-the-blank using the shared item format.
2. **Learning signal:** add teacher-authenticated aggregates by item and surface cards students
   want to practice again. Do not expose those aggregates through unauthenticated agent routes.
3. **Content generation:** generate cards from retrieved library chunks using structured
   outputs. Each generated item carries a source chunk, exact evidence quote, and concept tag.
4. **Quality controls:** the independent reviewer checks source support and clarity. Rejected
   items are regenerated up to the bounded retry count; failed sets require teacher edits.
5. **Evaluation:** use a fixed, teacher-reviewed dataset to measure item correctness,
   source support, ambiguity, and coverage with and without the reviewer. Report sample
   size and costs; do not treat one run as a quality guarantee.

## Design constraints

- Student answer submission must authenticate through the existing signed student session;
  do not accept a caller-supplied `student_id` as proof of identity.
- Keep game participation low stakes. The first feedback should be formative and aggregated
  for teachers, not used to change assignment grades.
- Misconception suggestions should require repeated evidence across attempts and learners;
  one wrong answer is not enough to label a misconception.
- Do not send student identifiers or chat content to generation or reviewer models.

## Model-backed work remaining

- [x] Implement generator and reviewer structured outputs.
- [x] Stop generation when retrieval finds no course source chunks.
- [x] Add authenticated student play for flashcards, matching, and fill-in-the-blank.
- [x] Add teacher-authenticated aggregate item insights, scoped to classes they own.
- [ ] With model access, measure reviewer benefit and latency/cost on labeled examples. The
  structured model path has not yet been exercised against live providers.

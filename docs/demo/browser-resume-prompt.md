# Resume browser verification after a reset

Paste everything below into the browser assistant. This is a browser task prompt, not
JavaScript for DevTools or a terminal command.

---

Resume testing AgenticTA at http://localhost:5173 using the visible browser UI.
Your previous context was reset. Use this handoff to continue the existing rehearsal.
Inspect the current state before acting; do not start the entire demo over.

## Scope and operating rules

- Let me enter teacher/student credentials when needed. Teacher username: `sarah_b`;
  the previously used synthetic student is `alice_j`. Ask for additional synthetic
  student credentials if the teacher UI does not provide them. Do not guess passwords.
- Use separate browser profiles for different users if supported. Otherwise sign out
  and back in deliberately; verify the displayed identity and class before each write.
  Ordinary tabs may share the same login session.
- Creating labeled DEMO records, making small real model calls, and approving correct
  demo revisions through the UI are authorized. Modify only the existing demo records
  described below and new labeled demo records in those classes.
- Preserve Alice's completed work, the unpublished manual draft, and the rejected
  revision. Do not delete/reset data, edit source code, write directly to the database,
  manufacture progress through scripts/localStorage, or bypass enrollment or approvals.
- Do not read or expose environment files, passwords, tokens, or authorization headers.
- Wait for slow operations and inspect their current status before retrying. Do not
  double-click approvals or regenerate merely because a request takes time. Record a
  persistent provider failure and continue independent tests.
- If the app is unavailable, report the URL and visible error and ask me to start the
  servers. Do not report an application failure when the server is simply stopped.

## Existing state from the previous browser run

These are historical observations, not results you have verified in this session.
Match the names and IDs in the UI; report discrepancies instead of inventing replacements.

| Location | Existing records |
|---|---|
| Fresh demo class, class ID 6 | Name begins `Algebra 2 DEMO`; four uploaded files, four approved calendar events, published assignment 13, and an unpublished `DEMO - manual authoring check` draft |
| Assignment 13, class 6 | `DEMO - Factoring Signs and Checking by Expansion`; 10 flashcards, 8 matching pairs, 8 fill-in items, 2 multiple-choice questions, 1 explanation |
| Existing `Algebra II - Period 2`, class ID 1 | Published assignment 14, `DEMO - Negative Constant Factor Signs`; Alice completed it |
| `Intro to CS - Period 6`, class ID 4 | Used only to check isolation; previously showed no files/modules |
| Class 6 material revisions | First draft rejected; second draft exists but was never actually submitted for publication approval |

Previously passed: uploads, classification, search, calendar validation/approval, generated
and manual module creation, Alice's three practice games, mastery gate, guided-hint tutor,
completion persistence, and class isolation. Generation took about two minutes.

Alice's assignment 14 completion showed 10/10 points, 50% first-try accuracy,
100% fixed with help, and 100% practice mastery. Backend inspection also found her stored
completion and two user tutor messages. Teacher UI reporting and completed-chat visibility
still need verification. Two messages in one student's question thread count as one
conversation, not two independent conversations.

Two code fixes have since been implemented and checked with targeted automated tests:

1. An unsubmitted material draft now offers **Submit for review**, followed by a separate
   **Approve for publication** action. It should no longer falsely look approved.
2. Game headings should use the module title, including for already published modules.

Verify these fixes in the browser. Automated checks do not establish a browser PASS.

## 1. Recover the session and verify the material approval fix first

Sign in as teacher, refresh the app, and select class 6. Find the existing direct material
revision in Teaching Improvements. The second run is `materials-c21aa2645d14`, revision 2,
draft file ID 6, based on lecture-notes file ID 3. These IDs are identification aids;
use the normal UI rather than constructing hidden endpoints.

The first run, `materials-b5a7f60aaaa8`, was rejected and must stay rejected.
The second draft previously had no approval record; its old "Approved" label was incorrect.

For the second draft:

1. Inspect the diff. It should explain that `(x - 2)(x - 3)` expands to
   `x^2 - 5x + 6`, so it does not factor `x^2 - x - 6`. The correct factorization is
   `(x - 3)(x + 2)`. Check that unrelated examples, dates, and sections are preserved.
2. Confirm the current Library notes remain unchanged before publication approval.
3. If the draft is unsubmitted, click **Submit for review** once. Verify a pending
   publication review appears and the Library original is still current.
4. Approve through **Approve for publication** only if the diff is correct. If an
   approval already exists, inspect its state and continue from there; do not submit twice.
5. Refresh Library and inspect the resulting current notes and downloadable document.
   Confirm the approved example appears and unrelated text remains intact. Version numbers
   may have gaps because rejected drafts also consumed version numbers.
6. Refresh again and confirm the published result persists.

If submission/publication fails, capture the exact visible state/error and leave the draft
intact. Do not create repeated replacement drafts to conceal the failure. If the existing
draft is stale because its base changed, report that and request one fresh labeled draft
through the UI; never force an old revision onto a newer base.

## 2. Verify existing student evidence and corrected game headings

In class 1, inspect Alice's assignment 14 results in Class, student details, and any module
briefing. Compare displayed completion, first-try accuracy, fixed-with-help, and mastery
against the historical figures above. Report the actual definitions/values shown; distinguish
missing UI data from a backend failure.

Try the normal UI for viewing Alice's completed tutor conversation. Record whether it is
accessible and survives refresh. If no transcript view is offered, mark UI transcript
visibility NOT AVAILABLE rather than claiming messages were lost.

Using Alice's session and the actual student/share link, inspect assignment 14's game
headings. Expect its real module title, not `Untitled module`. Preserve her completed
attempt; do not reset or resubmit it to check a heading.

## 3. Prepare two additional students and finish the analysis prerequisite

Assignment 14 originally had no selected source files, and class 1 had no Library files.
That likely contributed to the tutor's note that it could not find the question in the
unit notes. Inspect current state first. If the notes are still absent, upload the demo
lecture notes and worksheet to class 1 once, confirm readable text and Unit 1 classification,
and inspect whether the existing module/tutor can use them. Do not assume uploading a file
retroactively attaches it to a published module. Do not rewrite Alice's completed module.
Record any remaining grounding limitation and continue the evidence test if usable.

File location, if needed:
`C:\Users\merri\OneDrive\Desktop\IS 590R\FinalProject\AgenticTA\test_materials\algebra2_demo`

- `03_Unit1_Quadratics_and_Factoring_Notes.txt`
- `04_Unit1_Factoring_Practice_Worksheet.txt`

If the extension cannot read a local attachment/file, ask me to extract the ZIP and select
the file through the normal file picker. This failed previously with extension-selected
files and succeeded with direct selection. Do not keep retrying unreadable handles.

Use two additional distinct synthetic students enrolled in class 1. Inspect existing
attempts first to avoid overwriting completed work. For each eligible student:

1. Open assignment 14 through its real student link and complete the practice gate normally.
2. Intentionally choose the wrong two-negative-factor option for `Factor x^2 - x - 6`.
3. Open the question-specific tutor and use one of these messages:
   - Student B: `I thought (x - 2)(x - 3) worked because both signs are minus. How do I check the constant?`
   - Student C: `I tried minus two and minus three. Why do the factors need opposite signs when the constant is negative?`
4. Record the actual tutor response, make a genuine correction, and explain the sum/product
   rule in the student's own words. Finish the check-in and refresh to verify persistence.

This is intentional synthetic rehearsal evidence; label it as such. The target is Alice
plus two additional students, producing three grouped conversations about the same question.
Analysis requires at least three grouped conversations across at least two students.
Repeated messages from one student's same question do not satisfy that requirement.

Check current due dates before student writes. The original rehearsal used December 9,
2026 deadlines and December 10 lessons. If overdue, use supported teacher controls to move
only demo dates into the future consistently. If unavailable, report the blocker and use a
separate labeled future module only if necessary; record that it is a different module.

## 4. Analyze the actual evidence and test the misconception handoff

Return to teacher/class 1. Confirm the new students' work appears in reporting. Run
**Analyze course chats** once after the conversation prerequisites are satisfied.
Wait for completion and inspect the actual evidence, grouping, recommendation, and status.

The intended recurring difficulty is confusing factor signs when the constant is negative.
Do not force that finding: a model may split or suppress it. Saved seed insights are not
proof that this new analysis succeeded. Record insufficient evidence/provider errors exactly.

If the new analysis produces a supported and correct suggestion:

1. Use **Approve suggestion & request draft**. This authorizes drafting, not publication.
2. Inspect the chosen source file and proposed diff. Confirm the Library original remains
   current while the revision is awaiting its separate publication decision.
3. If needed, use **Submit for review**, then approve a mathematically correct revision
   through the publication approval control.
4. Inspect Library and its download after refresh. Verify the approved change and preservation
   of unrelated content. Record the analysis, draft, and publication as separate outcomes.

If analysis is blocked or produces no supported suggestion, mark the linked revision BLOCKED.
A successful direct revision in class 6 does not prove the misconception handoff works.

## 5. Finish independent gaps

- Download the existing class 6 calendar and inspect dates/events without republishing them.
  Expect December 8 reading, December 10 lesson, December 15 quiz, December 17 introduction;
  no December 12 Saturday quiz or December 11 no-school event, unless dates were explicitly shifted.
- With a known synthetic account that is not enrolled, open the real demo student link and
  verify access is denied. Verify it is actually non-enrolled before interpreting the result.
- If practical, create one small separate labeled demo module for **More direct support**,
  configured with reveal-after=2. Complete normal practice, make actual incorrect correction/
  explanation attempts, and check reveal behavior plus the own-words requirement. Two chat
  messages alone may not count as two attempts. Do not change assignment 14's tutor policy.
- Recheck class isolation by switching to CS and back. Do not modify CS.

Do not repeat all previously passed upload/generation/practice tests unless a new failure
requires it. Prioritize completing the unfinished evidence-to-improvement workflow.

## 6. Report and preserve the handoff

Use visible errors and read-only network/console diagnostics if available. Record request
method/path/status, elapsed time, and screenshots when possible, excluding secrets.
Distinguish an observed failure from a suspected cause. Model labels alone do not prove
provider inference succeeded; report only the evidence you actually have.

Return:

1. A table with each area marked **PASS / FAIL / BLOCKED / NOT TESTED**, separating
   **verified this session** from **previously reported**.
2. Direct revision submission, pending approval, publication, persistence, and download results.
3. Game-heading result, teacher metrics, and completed-transcript visibility.
4. Student/conversation counts, actual analysis result, and misconception-linked revision result.
5. Calendar download, non-enrolled access, and More direct support results.
6. Reproducible remaining defects ranked by presentation impact, with observed workarounds.
7. A compact restart handoff: class/module/run IDs, created records, current approval states,
   last completed step, and exact next action. Preserve all demo records for review.

Presentation goal: show source upload and calendar validation, a reviewed module, real
synthetic student practice/tutor evidence, then a separately approved evidence-driven
improvement to teaching material. Clearly label prepared scenes and recordings. Do not
claim measured learning gains, costs, or unobserved successes.

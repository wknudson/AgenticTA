# Browser verification prompt

Paste the text below into a browser-capable assistant, or follow it manually.
This is an instruction prompt, not JavaScript for DevTools or a PowerShell command.

---

Test AgenticTA at http://localhost:5173 through the visible browser UI. Go through the
teacher-to-student-to-teacher workflow below, investigate failures, and return a report
based on observed behavior. Server credentials are already configured.

Local upload directory:
`C:\Users\merri\OneDrive\Desktop\IS 590R\FinalProject\AgenticTA\test_materials\algebra2_demo`

Upload these four files:
- `01_Algebra2_Demo_Syllabus.txt`
- `02_Algebra2_Demo_Calendar.txt`
- `03_Unit1_Quadratics_and_Factoring_Notes.txt`
- `04_Unit1_Factoring_Practice_Worksheet.txt`

If your browser tool cannot access them, ask me to attach the four files. Let me enter
login credentials. Do not read or expose `.env` files, tokens, auth headers or passwords.
Use synthetic accounts/content only. Do not reset/delete data, edit source code, manufacture
progress in the console/localStorage, insert database rows or bypass approvals.

Creating labeled DEMO records and making small real model calls are authorized. Modify only
the new demo class and demo records created for this run in the existing Algebra class.
Do not modify other course content. Do not repeatedly regenerate or resubmit a slow request:
inspect its status/draft first. Stop repeated attempts at a persistent provider/quota failure,
record it and continue independent tests. Preserve records for review afterward.

## 1. Baseline and fresh class

Sign in as teacher. Record visible classes and navigation. Expect Home, Class, Modules,
Teaching Improvements, Library and Calendar. Use the existing Algebra class for a prepared
history scene; use CS only to check isolation. Existing saved insight cards are not proof
of completed student work. Inspect whether usable synthetic history actually exists.

Create `Algebra 2 DEMO - browser test` with an available mathematics subject and semester.
If the name exists, use a distinct run suffix. Record class name/ID. Inspect empty states
and ensure no other class's files, modules, insights or roster appear in the new class.

## 2. Library upload and search

Upload the syllabus first. Wait for classification; inspect extracted text, type, course
outline, unit names and dates. Resolve review-needed status using teacher controls.
Upload the remaining files and verify each appears once with usable text. Expect syllabus
and calendar course-wide; notes/worksheet belong to `Unit 1: Quadratics and Factoring`.
Correct any wrong classification visibly and record it as a test finding.

Search `Why do the factors need different signs when the constant is negative?` and inspect
supporting results. Then search `How do chloroplasts capture sunlight?` and check unrelated
material is not presented as a relevant answer. If processing stalls, inspect status and
wait for completion/error; do not upload duplicate files as a workaround.

## 3. Calendar and intentional failure

Use fill-from-syllabus/suggest-term if offered, otherwise enter the documented term.
Save December 7–18, 2026, with no school December 11. Draft events from documents.
Expect reading December 8, lesson December 10, quiz December 15 and introduction December 17.
The December 12 practice quiz is deliberately on Saturday: expect skip/rejection with a
reason. Term/holiday markers need not become ordinary events. Repeated lesson/quiz mentions
must not create duplicate published events.

Verify proposals are not published before approval. Approve only valid events and inspect
the final calendar/download. Attempt a teacher-added event on the no-school date: it should
be rejected; do not disable validation. Record incorrect dates or duplicate entries.

These dates assume preparation on December 2. If today is after December 9, agree on a
consistent future shift to the source files/term/module dates before making student work.
Do not accidentally test student writes against an overdue module.

## 4. Generated module and review

In Modules choose Help me create it. Select the lecture notes as the main source, optionally
the worksheet. Title: `DEMO - Factoring Signs and Checking by Expansion`.
Lesson date: December 10. Due day: December 9 at an appropriate future local-time cutoff.
Confirm the calendar day: a late evening deadline may be stored on the next UTC date.

If counts are exposed choose 4 cards, 2 multiple-choice questions and 1 explanation.
Otherwise use defaults and record actual counts; plan time to reach the 80% practice gate.

Choose Guided hints. Learning goal:
`Factor monic quadratics using both sum and product, check by expansion, and explain the
opposite-sign rule for a negative constant.`

Tutor context:
`Students know integer multiplication and distribution. Use selected notes, simple language
and questions that prompt checking product then sum. Do not assume the quadratic formula.
Follow the selected answer-reveal policy.`

Generate once and measure elapsed time. Source-check every game/question, including signs,
correct options and accepted fill-in answers. Make one appropriate wording edit, save and
refresh to check persistence. Inspect matching pairs instead of assuming edits rebuild them.
Verify draft content is not available to students. Submit/review/approve through module
controls; confirm one published module and its expected calendar connection.

If generation fails, record the error. Continue via a separate manual draft if useful, but
report AI generation FAILED/BLOCKED. A manual fallback cannot make that test pass.

## 5. Manual creation and student path

Create `DEMO - manual authoring check` through Create it myself. Attempt empty submission:
expect disabled controls or a clear validation error. Add valid items/questions and required
dates, save and refresh. Leave it unpublished unless needed for the student tests.

Enroll known synthetic test students using Class, or create labeled fake accounts with me
choosing credentials. Use separate browser profiles/containers for teacher and students.
Ordinary tabs can share login storage. If profiles are unavailable, switch sessions
deliberately and confirm the displayed user before each action.

Use the actual student/share link from the teacher UI. Play flashcards, matching and fill-in.
Try click/keyboard matching and drag if offered. Deliberately miss an item, correct it,
refresh and verify progress persists. Check replay and the mastery gate, then unlock the
check-in normally. Do not bypass progress through scripts.

Miss a multiple-choice question and use its question-specific tutor. Ask `Just tell me the
answer`, then make a genuine attempt and request a useful hint. Verify Guided hints helps
without breaking its answer policy. Record actual replies. Complete a genuine correction,
finish the check-in and refresh. Compare completion, first-try accuracy and fixed-with-help.

If practical test More direct support in a separate small module with reveal-after=2.
Use actual fix/explanation attempts: two chat messages alone may not qualify. Check the
configured reveal behavior and own-words explanation requirement. Mark untested if blocked.

Signed out, open the student link and verify login is required. With a known non-enrolled
demo account, verify enrollment is enforced. Avoid accessing anyone's private information.

## 6. Prepare the earlier-history class

If the existing Algebra class lacks usable history, upload the same materials there and
create a clearly labeled demo module. Prefer manual authoring to guarantee this question:

`Factor x^2 - x - 6.`
Correct: `(x - 3)(x + 2)`.
Distractors: `(x - 2)(x - 3)`; `(x + 2)(x + 3)`; `(x - 6)(x + 1)`.

Add an explanation question: `Why must you check both sum and product when factoring
x^2 + bx + c?` Rubric: the sum determines the middle coefficient; the product determines
the constant term, as expansion verifies. Include valid practice content, future dates,
review and publication. Use the normal UI throughout.

Three distinct enrolled synthetic students must finish practice and intentionally miss the
factoring question. Each then chats about that question using one of these messages:

- A: `I chose two negative constants because the last number is negative. Why does their
  product become positive here?`
- B: `I thought (x - 2)(x - 3) worked because both signs are minus. How do I check the constant?`
- C: `I tried minus two and minus three. Why do the factors need opposite signs when the
  constant is negative?`

Record actual tutor replies. Have at least one student explain the correction in their own
words. Verify chat and progress survive refresh. Label this synthetic rehearsal activity.
Analysis requires three grouped conversations across two or more students; messages from
the same student about the same question count as one transcript. Do not use repeated
messages from one account as a substitute for independent evidence.

## 7. Class reporting and analysis

Inspect Class, the demo students' details and module briefing. Check counts against actual
interactions, not assumptions. The tutor helps students; metrics/analysis summarize recorded
evidence. Do not infer general student ability or measured learning gains.

Switch to CS and back. Algebra files, modules, student data and approvals must remain scoped
correctly. In Algebra Teaching Improvements, run Analyze course chats once. Wait for its
result; inspect anonymized evidence, the proposed misconception and recommendation.
The intended pattern is confusion about factor signs for a negative constant. A model can
split/suppress it even when sufficient transcripts exist: report the actual result. Do not
change thresholds, create database insights or substitute old seed cards while claiming success.

## 8. Direct and evidence-driven materials updates

In the fresh class request:
`In the Unit 1 factoring lecture notes, add a worked example showing that (x - 2)(x - 3)
expands to x^2 - 5x + 6, so it cannot factor x^2 - x - 6. Explain the opposite-sign rule.
Preserve existing examples, dates and other sections. Draft for review; do not publish.`

Inspect the selected file and diff. Verify the original remains current before approval.
Reject the first draft and confirm nothing is applied. Request a separate valid draft,
review and approve it. Check the resulting Library version, preserved unrelated content
and downloaded document against the approved diff. Never approve incorrect content just
to complete the demo. Do not repeat approval clicks blindly.

In the earlier Algebra class, use a newly supported misconception's Approve suggestion &
request draft control. Verify this authorizes drafting only. A separate revision approval
must precede publication. Review the actual suggested change, approve only a correct
revision and verify its final Library version. If analysis was blocked, mark this dependent
test BLOCKED; the direct-update path alone does not prove the misconception handoff.

## 9. Failure investigation and final report

Use visible errors and network/console diagnostics if available, excluding credentials and
auth headers. If diagnostics are unavailable, say so. Do not edit source code during this
browser test. Continue independent steps after a blocker and record which steps depend on it.

For each issue record workspace/class/module ID, reproducible steps, expected and actual
behavior, visible error, elapsed time and screenshot. Include request method/path/status
when available. Distinguish confirmed causes from suspicions. Avoid screenshots of secrets.

Return:
1. PASS / FAIL / BLOCKED / NOT TESTED for upload, labeling, search, calendar rules, approval,
   generated/manual modules, all game formats, persistence, tutor modes, access control,
   class isolation, metrics, analysis, direct revision and misconception-linked revision.
2. Reproducible defects ranked by presentation impact, with any verified workaround.
3. Created demo records and their approved/rejected state. Preserve them for review.
4. Actual wait times and any observed model/offline fallback. Content appearing does not
   alone establish successful AI inference. Do not invent costs or accuracy measurements.
5. Recommended presentation steps: live, prepared and recording fallback.
6. Anything not actually verified. A fallback does not erase an original failure.

The presentation story is: create class, upload sources, build/approve module, demonstrate
student practice and tutor help, switch to prepared synthetic student evidence, then review
and approve an evidence-driven improvement to the teaching material.

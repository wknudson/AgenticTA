# Browser test and presentation demo pack

Prepared December 2, 2026. This is a rehearsal plan, not a completed browser verification.

- App: http://localhost:5173
- [Browser testing prompt](browser-test-prompt.md): paste into a browser-capable assistant or follow manually.
- Upload exactly the four numbered `.txt` files in [the demo folder](../../test_materials/algebra2_demo/).
- They contain synthetic content only. Do not upload these instructions as course materials.

## What is available and what needs preparation

I checked the current code and read the local database without changing records. Teacher 1's
visible classes are Algebra II - Period 2 (class 1) and Intro to CS - Period 6 (class 4).
Each has four active students and two saved insight cards, but no Library files, published
check-ins, practice outcomes or tutor messages. Other teachers own other classes in the
database. These counts are a preparation-time snapshot.

Consequently, the earlier-student-history scene still needs rehearsal. Existing insight
cards are not evidence that students completed a new module. Do not present them that way.

| Demo need | Prepared | Browser work remaining |
|---|---|---|
| Third class | Proposed name: Algebra 2 DEMO | Create class and enroll synthetic students |
| Uploads | Syllabus, calendar, lecture notes, worksheet | Upload syllabus first; inspect labels/text and resolve review |
| Calendar | Valid dates plus a deliberate Saturday conflict | Save term settings, draft, inspect skips and approve valid events |
| Module | Notes with 15 definitions and worked examples | Generate, source-check, configure tutor, approve and play |
| Student evidence | Sample question and three conversations in the prompt | Prepare an Algebra module and work through it as three students |
| Material revision | Exact direct-update instruction in the prompt | Inspect diff, reject one draft and approve a separate correct draft |
| Misconception handoff | Existing analysis-to-materials implementation | Analyze stored synthetic chats, approve drafting, then approve revision separately |
| Diagnostics | Report template in the prompt | Capture actual errors, timing and screenshots |

The code accepts `.txt` uploads, extracts ISO dates, accepts selected filed Library sources,
supports manual/generated modules, and stores tutor context and reveal policy. Provider access,
small inference calls, structured responses, embeddings and authenticated health were checked
earlier. None of those checks proves this complete new browser scenario succeeds.

## Calendar reference

| Date in 2026 | Purpose | Expected result |
|---|---|---|
| Monday December 7 | First day | Term start |
| Tuesday December 8 | Unit 1 reading | Valid reading event |
| Thursday December 10 | Unit 1 lesson | Valid event; module lesson date |
| Friday December 11 | Planning day | No school |
| Saturday December 12 | Planted practice quiz | Skip/reject with explanation |
| Tuesday December 15 | Unit 1 quiz | Valid assessment; duplicate mentions merged |
| Thursday December 17 | Unit 2 introduction | Valid event |
| Friday December 18 | Last day | Term end |

Use December 9 as the module due day, in the teacher's local time. Its stored UTC timestamp
may fall on December 10; verify the intended day in the UI. Uploading files alone does not
publish calendar events: inspect extraction, fill/save term settings, draft and approve.
If rehearsing after December 9, shift the whole schedule into the future consistently,
preserving weekday relationships, before uploading. Past due dates block student writes.

## Two-class story and identities

Use the fresh class for live creation. Use the existing Algebra class for the prepared
student-evidence scene. Upload copies of the same materials there and create a clearly
labeled demo module first. Keep CS as a class-isolation check.

Use known synthetic accounts only. Three distinct students chatting about the same question
provide three grouped conversations. Repeating messages as one student does not suffice:
analysis groups by student/question and requires at least three conversations across at
least two students before recommending a recurring difficulty. Actual model grouping can
still split/suppress the intended pattern; record that result honestly.

Prefer separate browser profiles/containers for teacher and students. Tabs in one profile
can share localStorage and replace each other's session. Otherwise sign out/in deliberately
and verify displayed identity. Let the operator enter credentials; keep them out of reports.

## Test versus presentation

Full rehearsal covers uploads, both module paths, three game formats, tutor policies,
persistence, class reporting, analysis, two-stage approvals and downloads. It will take
longer than the presentation because generation, mastery practice and local analysis take time.

For the short presentation: create the fresh class, upload files, show calendar validation,
review a prepared module draft, play one interaction, switch to the prepared class, show
actual synthetic student evidence and a saved tutor reply, then review a misconception-linked
revision. Label pre-generated results and recordings. Do not spend stage time completing
every student's practice gate or waiting through all inference calls.

Completion is participation evidence; a mistake is a formative signal. Neither establishes
a student's general ability or a measured learning gain. The tutor helps with the question;
Class/briefing and misconception analysis summarize the recorded activity.

## Evidence and scope

The prompt authorizes a browser tester to create clearly labeled demo records, perform small
model runs and review actual outputs. It does not authorize database resets, console-created
progress or arbitrary changes to existing course content. No complete browser run was
performed while preparing this pack. The files are saved locally and are not committed.

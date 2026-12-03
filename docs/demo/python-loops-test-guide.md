# Python loops rehearsal

Prepared December 3, 2026. These are new synthetic materials, not a completed app test.

## Upload and setup

Use Intro to CS or create a new labeled demo class. Upload the four numbered text files
from `test_materials/python_loops_demo/`, syllabus first. Extract the ZIP before selecting
files through the normal file picker. Do not upload this guide as course material.

Expect syllabus/calendar course-wide and notes/worksheet in `Unit 1: Python Loops and Boundaries`.
If using a new class, enroll your synthetic students through Class before testing access.
Their existing accounts do not automatically gain access to new classes.

## Suggested module

- Title: `DEMO - Python Range Boundaries and Loop Tracing`.
- Main source: lecture notes; worksheet optional.
- Goal: Predict range values, trace an accumulator, and explain why range excludes stop.
- Tutor mode: Guided hints.
- Tutor context: Students know integers, variables, lists, and comparisons. Use Python 3.
  Ask students to list range values before tracing the accumulator. Follow the selected
  answer-reveal policy. Do not introduce advanced iteration features.
- Lesson date: December 17, 2026. Due date: December 16 at a suitable local cutoff.
- Use the smallest useful practice set exposed by the editor for a quicker run.

Review generated content for source support, indentation, output, accepted answers, and
unambiguous wording. To guarantee the diagnostic question below, edit the generated draft
before publishing or author a manual module. Generation may choose different questions.

## Diagnostic question

What does this Python 3 program print?

```python
total = 0
for i in range(1, 5):
    total = total + i
print(total)
```

Correct option: `10`. Distractors: `15`, `5`, `6`.

Explanation question: `Why does range(1, 5) not include 5, and what stop value would include it?`

Reference: stop is excluded; range(1, 6) includes 1 through 5.
Preserve indentation in the question display so print is visibly outside the loop.

## Three synthetic tutor conversations

Use the new module's actual student/share link, not the old assignment 14 link. Previously
completed students can attempt a new module without resetting old work.

For three distinct enrolled synthetic students, finish practice and intentionally choose
15 on the diagnostic question. Chat BEFORE correcting the question:

1. `I added 1 through 5 and got 15. Why doesn't range(1, 5) include the 5?`
2. `I thought start and stop were both included. Which numbers does range(1, 5) actually give the loop?`
3. `I expected five iterations because the stop says 5. Why does this loop add only four numbers?`

Read actual replies and ask a relevant follow-up. Refresh while unresolved to verify chat
persistence. Then correct to 10, explain the excluded stop in the student's own words,
and finish the check-in. Report actual tutor behavior. Label these as simulated evidence.
Three messages from one student's same question are not three conversations. Analysis
requires three grouped conversations across at least two students; a finding is not guaranteed.

## Search, calendar, and revision checks

Relevant search: `Why does my range loop stop one number before the endpoint?`
Unrelated search: `Why do plants need chloroplasts?`

Calendar term: December 14-23. No school: December 18. Valid events: reading December 15,
lesson December 17, quiz December 22, introduction December 23. The December 19 Saturday
quiz should be withheld. If testing after December 16, shift the schedule consistently into
the future before student work; do not bypass overdue controls.

Suggested direct revision, or goal after a supported analysis recommendation:

> Add a side-by-side trace table comparing range(1, 5) and range(1, 6), showing included
> values, each running total, final output, and excluded stop. Explicitly address the
> mistaken prediction of 15 for the original program. Preserve all other examples.
> Draft for teacher review before publication.

Inspect the diff, submit for review if needed, and separately approve publication only
when correct. Verify the new Library version and download after refresh. Keep any failed
generation or analysis result in the report even if a manual fallback is used.

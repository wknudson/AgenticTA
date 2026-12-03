# LangSmith evidence for the AgenticTA presentation

## Summary

The exported traces support a complete synthetic rehearsal of the teaching-improvement
workflow: recorded student questions, an aggregate misconception finding, a materials agent
searching and reading course notes, a generated revision, a publication approval interrupt,
and application of version 2 after approval.

The strongest presentation example is materials thread `materials-72d51b6d6bd4` in class 1.
Use its three related traces together; drafting, submitting for review, and approving are
separate invocations. These records complement the manually verified Library/download result.

Source: local export `data/langsmith-export-20261202-220407/` from six named projects.
Raw files and the ZIP remain in Git-ignored local storage. This report contains no credentials.
Inspection was read-only and did not rerun agents or alter application state.

## Export coverage and interpretation

There are 258 trace files containing 3,026 distinct run records across the six projects.
Observed start times span November 19 through December 3, 2026 UTC. Late December 3 UTC
records correspond to the evening of December 2 in America/Denver.

| Project | Exported traces | Unique run records | Root runs with an error | Root runs without an end time |
|---|---:|---:|---:|---:|
| filing | 153 | 1,737 | 0 | 1 |
| games | 17 | 201 | 2 | 0 |
| materials | 15 | 508 | 0 | 1 |
| misconceptions | 19 | 19 | 0 | 0 |
| scheduler | 9 | 178 | 0 | 0 |
| tutor | 45 | 383 | 0 | 0 |

These are historical development records, not a standardized evaluation dataset. They mix
different code revisions, model configurations, offline/live paths, and kinds of invocation.
Tutor roots include tutor calls, judging sequences, and retrieval; filing roots include
ingestion and batching. A trace count is not a count of students or complete user workflows.

The exported status fields are blank, so this report uses the actual error and end-time
fields. Absence of a root error does not prove correct educational content or successful
publication. Incomplete records may reflect an active or incompletely logged run at export;
the export alone does not establish the cause.

## Main presentation trace

### 1. Analysis of recorded student conversations

Project: `agentic-ta-misconceptions`

Trace ID: `01a23a33-4b9e-72d9-b19d-b04be8c88539`

Recorded metrics:

- 22 user messages read.
- 7 grouped conversations analyzed.
- 1 supported topic and 1 suppressed cluster.
- 26.015 seconds of analysis time.
- Model: `ollama:qwen2.5:7b`.
- `offline: false`, `demo_fixture: false`.

The browser card supplied the topic, anonymized examples, and five-student support count.
The metrics trace itself does not contain raw chat text or those detailed examples.
That is consistent with the implementation's deliberate exclusion of analysis content from
tracing. Do not enable raw student-content tracing merely to fill in a presentation slide.

An earlier trace, `01a23a0f-c1cb-71a5-8461-05ba25c3cd52`, recorded 15 messages, 4 grouped
conversations, 0 supported topics, 2 suppressed clusters, and 21.689 seconds. Show this as
an example of a result withheld for insufficient grouped support, not as proof the model
always groups correctly. The grouping assignments were not retained in these metrics.

### 2. Agent inspects sources and drafts a revision

Project: `agentic-ta-materials`

Trace ID: `01a23a38-60da-7536-ac23-2556287ad917`

Thread: `materials-72d51b6d6bd4`; mode: `workers`; class: 1.

The input explicitly references the teacher-approved factoring recommendation and requests
a focused draft without publication. The run took 11.054 seconds.

| Observed tool | Input or purpose | Observed result | Duration |
|---|---|---|---:|
| `search_library` | Factoring topic | Relevant lecture notes, file 7 | 315 ms |
| `search_library` | Negative-product/sign-combination query | Relevant worked-example excerpts | 340 ms |
| `list_files` | Inspect class resources | Notes at version 1 | 9 ms |
| `read_file` | `file_id: 7` | Read the current notes | 13 ms |
| `draft_revision` | Add a focused sign-combination subsection, preserving other text | Draft file 8, version 2, replacing file 7 | 2,178 ms |

The two searches and file listing overlap in time; they are not a strictly serial sequence.
The draft result reports one applied edit, no failed edits, and no warnings. Human review
and the browser/download checks establish the document's mathematical correctness separately.

There are five LLM run records in this drafting trace. Their recorded costs sum to
$0.004728. This is the recorded model cost for this invocation, not the whole classroom
workflow, teacher review cost, or a billing reconciliation.

### 3. Publication is paused for teacher review

Trace ID: `01a23a39-c13a-722a-a091-4b3c32030f3b`

Same materials thread; root duration: 34 ms.

The `request_review` child records an intentional `GraphInterrupt` with:

- Action: `apply_revision`.
- Arguments: `draft_file_id: 8`.
- Allowed decisions: approve or reject.

This is an expected human-review checkpoint, not an application crash. It can appear as an
error event at the child level because LangGraph uses an interrupt to suspend execution.
Do not count intentional approval interrupts as provider failures.

### 4. Teacher approval resumes the action

Trace ID: `01a23a39-cc3f-723c-92b3-bbed2c29cd90`

Same thread; root duration: 448 ms.

The input resumes with an approve decision. The `apply_revision` tool takes draft file 8
and returns `applied: 8`, `version: 2`, `archived: [7]`. Tool duration: 414 ms.
The review and approval traces contain no LLM calls. The observed timestamps place the
approval invocation about 2.8 seconds after submission; that interval is not a reliable
measure of total teacher review effort because the diff was already visible beforehand.

The operator then manually verified Library version 2 and downloaded the document.
The downloaded document contained the new sign-combination section and correct examples.
Use the trace and the downloaded-document evidence together to demonstrate the final outcome.

## Earlier games failures and recovery evidence

Two of the 17 exported games roots contain provider errors:

- `01a23862-ca50-771c-b46e-3fca72e728f9`
- `01a23863-3807-76d7-825d-0f6bda5586ad`

Both record Anthropic HTTP 400 errors stating that `temperature` is deprecated for the model.
They occurred December 2 at approximately 20:12 UTC. A later games invocation at 20:13 UTC
completed without a root error. Subsequent browser testing also verified generated content,
but a later error-free trace alone would not prove content correctness or prove the precise fix.

Across this export, the games root-error fraction is 2/17, approximately 11.8%. The earlier
dashboard's 20% used a seven-day window and a different denominator. Do not mix those rates
or call either a measured end-user failure probability.

## Recorded model costs

To avoid counting parent totals again, costs below sum `total_cost` only for distinct LLM
run records with a recorded value. Missing values remain unknown rather than being converted
to free inference. There are 273 LLM run records; 131 have a recorded total cost.

| Project | LLM records | Records with total cost | Recorded cost subtotal USD |
|---|---:|---:|---:|
| filing | 148 | 82 | 0.1548215 |
| games | 16 | 8 | 0.0090967 |
| materials | 42 | 34 | 0.0303423 |
| misconceptions | 0 visible LLM records | 0 | Not observable from child calls |
| scheduler | 22 | 7 | 0.0052889 |
| tutor | 45 | 0 | Not recorded |
| **Total** | **273** | **131** | **0.1995494** |

This approximately $0.20 subtotal covers the exported historical records with prices, not
one demo run or the application's complete operating cost. Some cloud calls lack costs;
local inference consumes hardware, electricity, and time. Analysis metrics explicitly record
zero provider cost, but model child calls are intentionally not traced. Embedding expenses,
LangSmith charges, setup, maintenance, and human review are not established by this subtotal.

## Suggested slide and screenshot selection

For the Phase 2 slide, open the main drafting trace and expand the source-search, read, and
draft tools. Show only the relevant inputs/results, with readable cropping. Then show the
review trace's intentional pause and the approval trace's application result. Join these with
their shared thread ID in speaker notes, rather than pretending one trace includes all steps.

Suggested slide text:

> The materials agent searched and read the class notes, drafted a focused revision in
> 11.1 seconds, and applied version 2 only after a separate teacher publication approval.

For evaluation, pair the 26.015-second analysis metrics with the browser's supported
factoring card. Label all student activity synthetic. Include the earlier zero-result run
and the games parameter failures as limitations and development evidence.

For cost, use the selected drafting run's $0.004728 recorded model cost with its narrow scope
clearly stated. Put the historical $0.1995494 subtotal and missing-cost coverage in backup
material. Neither figure supports a per-student or per-class forecast without further data.

## Limits and remaining preparation

- Trace metadata identifies the selected materials run as `cecf5bd-dirty`; it ran on an
  uncommitted working tree. The fixes were later merged at `d7d1007`. Do not label these
  earlier traces as runs performed from a clean checkout of that final commit.
- A later materials invocation beginning 04:51 UTC is unfinished in this export and has
  a draft based on version 2. It is separate from the verified version-2 example. Do not
  claim its final publication or treat it as needed for the already completed story.
- No further agents were invoked during this analysis. No outstanding drafts were approved.
- Retain screenshots and a short recording of the verified before/pending/applied/download
  sequence. Measure human review time separately and reconcile provider usage if claiming
  actual financial cost. These traces do not establish educational effectiveness.

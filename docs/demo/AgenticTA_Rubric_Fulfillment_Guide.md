# AgenticTA Rubric Fulfillment Guide

## Purpose and how to use this guide

This guide maps the Fall 2026 IS 590 group presentation rubric to the AgenticTA project and the evidence available for the team's final materials. The class presentation and Q&A have already taken place. The attached rubric supplies grading criteria; it is not a set of project implementation instructions. Use this guide to complete the matrix and final submission, and to document what the presentation demonstrated. Keep claims tied to available evidence, and label retrospective, synthetic, and measured results accurately.

The project is strongest when presented as a teacher workflow: a teacher files and searches course material, the system detects a recurring learning question, an agent uses tools to draft a focused change, and the teacher approves before that change becomes available. Phase 1 is the reliable retrieval foundation. Phase 2 adds model-directed choices and consequential actions with human review. The project has useful implementation and trace evidence, but it has not established learning gains, general classroom effectiveness, or a completed team alternatives matrix.

## Status at a glance

| Rubric area | Points | Evidence status | What the team should show or finish |
|---|---:|---|---|
| Problem understanding and context | 15 | Strong project context; presentation story must be explicit | Name the teacher, course workflow, pain point, and concrete consequence for a non-expert audience |
| Alternatives and Agentic Opportunities Matrix | 10 | Not complete in the supplied project materials | Fill the instructor's matrix with actual alternatives and team-agreed rankings; identify retrospective analysis honestly |
| Phase 1 implementation | 10 | Implemented and has a saved small evaluation | Demonstrate Library filing/search and show the 32-file, 25-query comparison with limits |
| Phase 2 implementation | 10 | Implemented; strong materials trace and manually checked result | Show tool selection, source inspection, draft, approval pause, resumed application, and resulting version |
| Architecture and orchestration | 10 | Architecture is implemented and documented | Explain why different tasks use fixed pipelines, agents, or graphs; connect design choices and mistakes to metrics |
| Guardrails and human review | 10 | Approval path is traced; code describes other safeguards | Show a real approval gate or rejection keeping a change unpublished; explain class scope and blocked actions |
| Evaluation evidence and next steps | 10 | LangSmith export and small local evaluations exist; broad evaluation remains | Put sample sizes, latency, errors, model/mode, and acceptance limits beside results; propose non-hosting extensions |
| Cost/benefit honesty | 10 | Partial cost figures exist; complete both-phase time/cost comparison does not | Separate recorded model subtotals from total cost; measure manual and system time, review, setup, and risks for both phases |
| Presentation clarity and time | 10 | Presentation completed in class, as reported by the user; the deck/recording and timing were not supplied for review | Use the delivered presentation or team notes to document the narrative, timing, and any improvements for the final materials |
| Q&A handling | 5 | Q&A completed in class, as reported by the user; answers and participation were not supplied for review | Capture the questions asked and the team's answers if useful for the final submission; do not treat the preparation prompts as evidence of live performance |

## Criterion-by-criterion explanation

### 1. Problem understanding and context — 15 points

**What the rubric rewards:** State the organization/context and the specific problem in concrete terms that a non-expert can follow.

**How AgenticTA addresses it:** AgenticTA is a teacher-focused LMS with an AI-assisted teacher workflow. Teachers manage course files, dates, materials, practice activities, and student questions across separate tasks. The project joins those tasks in a teacher dashboard. A useful concrete story is: a teacher sees several students struggle with the same concept, checks the course sources, prepares a focused explanation or practice item, and publishes it only after review.

**What to say/show:** Open with a one-minute before/after story, not a list of technologies. Name the fictional or synthetic class clearly. Show a source file, a recurring question, and the reviewable material change. Explain the teacher's work and why the proposed change helps.

**Evidence:** `README.md`; `docs/flipped-classroom-plan.md`; `docs/demo/langsmith-evidence-report.md`.

**Accuracy limit:** Student activity in the featured trace is synthetic rehearsal data. The project has not demonstrated measured student learning improvement or production classroom outcomes. Avoid framing a prototype workflow as a proven institutional deployment.

### 2. Prioritization versus alternatives and the Agentic Opportunities Matrix — 10 points

**What the rubric rewards:** Name several genuine alternatives and show matrix-based reasoning for ranking the selected opportunity first.

**Current state:** The project plan explicitly says the team still needs to confirm its matrix and the actual alternatives it considered. No completed, team-approved matrix was found in the supplied materials. Do not say the matrix selected AgenticTA's scope historically unless that is true.

**How to finish:** Use the instructor's matrix format if available. Compare several plausible teacher opportunities, for example:

1. Search and organize course materials (the Phase 1 foundation).
2. Identify recurring misconceptions and recommend a reteaching focus.
3. Draft course-material revisions from approved teacher direction.
4. Generate and review study games or check-in activities.
5. Extract dates and prepare a class calendar.
6. Provide a read-only tutor that guides students through questions.

These are candidate comparison rows, not a claim that the team considered or scored them earlier. Have the team agree on impact, feasibility, fit for agent action, data readiness, and manageable risk. Record evidence behind each score and test whether reasonable changes in weights change the top-ranked opportunity. If this is completed after implementation, label it a **retrospective prioritization**.

**How to explain the selection:** Connect the top-ranked opportunity to the teacher problem, available course/student evidence, the ability to act through tools, and the safeguards that make action reviewable. A useful story to evaluate is misconception-to-material revision because it links an observed need to a source-grounded draft and a teacher approval. Let the team's real scores determine the conclusion.

**Evidence:** `docs/project-completion-and-presentation-plan.md`, especially its matrix method and candidate alternatives. This is a work plan, not the completed matrix.

### 3. Phase 1 implementation — 10 points

**What the rubric rewards:** A working, demonstrated non-agentic foundation that sensibly matches the problem.

**How AgenticTA addresses it:** The Library filing pipeline extracts, labels, indexes, and searches course materials. It is intentionally a fixed pipeline rather than an agent: uploads follow predictable steps, so a deterministic workflow is easier to audit and less costly than asking a model to plan every upload. Search supports semantic retrieval alongside keyword behavior.

**Saved evaluation:** The filing evaluation used a 32-file Biology course and 25 labeled search questions. The project report records semantic hit@1 of 0.96 versus 0.76 for keyword search; semantic search scored 0.93 on paraphrases versus 0.67 for keyword. Hybrid search had 0.88 top-hit accuracy and 1.00 hit@5. Use the exact evaluation report and clarify that this is a small existing sample, not a fresh experiment performed for the presentation.

**Demo:** Search a paraphrase, open the matching source excerpt, then try an unrelated or wrong-course query and explain what an appropriate result looks like. State where LLM extraction or labeling is used and which steps are ordinary code.

**Evidence:** `agents/app/agents/filing/README.md`; `agents/evals/results/filing_eval_20261120-1222.md`; related JSON evaluation results.

**Limit:** Retrieval quality on this labeled sample does not guarantee correctness for every course or query. The evaluation includes prior labeling work; the latest score should not be presented as a brand-new end-to-end filing study.

### 4. Phase 2 implementation — 10 points

**What the rubric rewards:** A genuinely agentic system that uses tools and takes action, visibly extending what Phase 1 exposed.

**How AgenticTA addresses it:** Phase 2 includes teacher-facing agents that can select among tools, inspect class resources, draft changes, and in some cases resume after a human decision. This is beyond simply wrapping a chatbot response. The clearest supplied action story is the materials workflow linked to a misconception recommendation.

**Best trace sequence:** In LangSmith project `agentic-ta-materials`, show three related trace IDs from the same thread `materials-72d51b6d6bd4`:

1. `01a23a38-60da-7536-ac23-2556287ad917`: searches the Library, lists and reads the current notes, then drafts version 2. The run took 11.054 seconds. The draft reports one edit, no failed edits, and no warnings.
2. `01a23a39-c13a-722a-a091-4b3c32030f3b`: the `request_review` step intentionally interrupts with an approval/rejection choice before applying the revision.
3. `01a23a39-cc3f-723c-92b3-bbed2c29cd90`: an approve decision resumes the workflow; `apply_revision` applies version 2 and archives version 1. The tool took 414 ms.

The operator separately checked Library version 2 and downloaded the document. Pair this trace sequence with the visible before/pending/applied/download state. These are separate invocations, not one trace. The event proves a tool action and an approval-gated state transition; it does not prove broad educational effectiveness.

**Evidence:** Full raw LangSmith export is included in `LangSmith_Export_Full.zip`; readable interpretation is in `LangSmith_Evidence_Report.md`; implementation details are in `agents/app/agents/materials/README.md` and `docs/demo/langsmith-evidence-report.md`.

### 5. Architecture and orchestration justification — 10 points

**What the rubric rewards:** Justify sequential, hierarchical, or collaborative patterns against the actual problem shape; name design mistakes and success metrics as they apply to this system.

**How to explain the architecture:** AgenticTA uses different patterns where they fit different tasks. The filing phase is a fixed pipeline. The scheduler uses `create_agent` with deterministic tools and human-in-the-loop middleware. Materials supports a solo planner/executor baseline and a workers mode. Games uses a `StateGraph` with generation and an independent review step. Misconception analysis is a privacy-oriented local-model pipeline. The tutor is deliberately read-only. A shared approval inbox and shared tool-safety helpers govern consequential actions. Do not claim every subsystem is a dynamic autonomous agent.

**Mistakes to discuss and how the design responds:**

- Using a model for deterministic date arithmetic: keep date validation and calculations in code.
- Allowing publication before review: pause consequential material changes for teacher approval.
- Letting a task cross class/resource boundaries: enforce session and resource scope and show a denied access case if available.
- Tracing private chat content: trace aggregate analysis metrics, not raw student conversation text.
- Treating reviewer agreement as ground truth: compare against human labels and count errors missed and good items rejected.
- Calling a fixed graph dynamic planning: distinguish predefined state transitions from model-selected tools.
- Treating seeded activity as measured learning: label synthetic and seeded evidence accurately.

**Metrics to connect:** retrieval hit@1/hit@5 and false relevant results; factual/source correctness; tools selected and valid arguments; premature or cross-class changes; approval/resume behavior; latency and retries; false acceptance/rejection; review time; and known cost coverage. The plan contains proposed acceptance thresholds; label them proposals until the matching evaluation has actually been run.

**Evidence:** `agents/README.md`; each `agents/app/agents/<agent>/README.md`; `agents/app/shared/guardrails.py`; `agents/app/shared/hitl.py`; `docs/project-completion-and-presentation-plan.md`.

### 6. Guardrails, middleware, and human-in-the-loop — 10 points

**What the rubric rewards:** Consequential actions are gated and there is evidence that a guardrail actually triggers.

**How AgenticTA addresses it:** The shared agent guidance requires approval for student-visible material or changes to dates/points. The materials trace records an intentional `GraphInterrupt` for `apply_revision`, followed by a separate approve/resume trace. Shared middleware/tool checks also block unsafe action categories, and class/resource scope is designed to prevent cross-class access.

**What to show:** Demonstrate the pending draft, its diff, and the fact that it is not yet published. Reject a separate draft and show it remains unapplied, or show the approval checkpoint and then approve only after review. If claiming class isolation or blocked delete/grade/message actions, show a direct, observable denied case; code comments alone are not a trigger demonstration.

**Interpret the trace correctly:** The `GraphInterrupt` is expected control flow, not a provider failure. The approval trace contains no model call; it resumes the paused action. The operator's verified Library/download result supplements LangSmith's event record.

**Evidence:** Main materials traces above; `agents/app/shared/guardrails.py`; `agents/app/shared/approvals.py`; `agents/app/shared/hitl.py`; `agents/README.md`.

**Limit:** The included export directly supports the materials approval flow. Do not imply that it demonstrates every guardrail type. Rehearse a rejection or denied-scope event if using those as live claims.

### 7. Evaluation evidence and next steps — 10 points

**What the rubric rewards:** Trace-level evidence for tool calls/reasoning steps/latency, a stated basis for "good enough," and several concrete non-hosting extensions.

**LangSmith export coverage:** The supplied export contains 258 trace files and 3,026 distinct run records across six projects: filing, games, materials, misconceptions, scheduler, and tutor. The export spans historical development activity, different revisions/configurations, and varied invocation types. It is not a standardized evaluation set, and counts of traces/runs are not counts of students or completed user workflows.

**Useful specific results:**

- Misconception analysis trace `01a23a33-4b9e-72d9-b19d-b04be8c88539` read 22 synthetic user messages across 7 grouped conversations, found 1 supported topic and suppressed 1 cluster, and took 26.015 seconds using `ollama:qwen2.5:7b`. The trace deliberately omits raw chat content.
- An earlier analysis trace found no supported topics from 15 messages and 4 grouped conversations, showing a result withheld for insufficient grouped support.
- Materials draft trace took 11.054 seconds and includes search/read/draft tool records. Approval pause and resume are separate traces.
- Games has two provider-error roots among 17 exported roots; both report an Anthropic HTTP 400 for deprecated `temperature`. A later invocation is error-free. Do not claim that an error-free later trace proves the precise fix or correct educational content.
- Costs with recorded values sum to about $0.1995494 across 131 of 273 visible LLM records. The selected materials drafting invocation has $0.004728 of recorded model cost. Many records lack cost, tutor shows no recorded cost, and the figures exclude human work and several operating costs.

**How to decide whether a result is good enough:** State an acceptance rule before showing results. For example, use human source review to decide if a published educational item is correct, track all known factual errors before correction, and require no known factual errors in the small demo set. For the action path, require the right source/class, valid tool arguments, no state change before approval, and the intended final version after approval. If the team has not run a proposed test, present the threshold as a next step, not a result.

**Concrete non-hosting extensions:** broader course validation on labeled examples; a teacher feedback loop that converts useful/incorrect recommendations into evaluation labels; a measured local-model size/latency/quality comparison; accessibility and device review with students; and version/provenance visibility that traces an item to the source and published version. These extend evaluation and product quality without implying a hosting project.

**Evidence:** `LangSmith_Export_Full.zip`; `LangSmith_Evidence_Report.md`; `agents/evals/results/`; `agents/app/agents/misconceptions/README.md`; `docs/project-completion-and-presentation-plan.md`.

### 8. Cost/benefit honesty for both phases — 10 points

**What the rubric rewards:** Concrete costs and risks alongside benefits for Phase 1 and Phase 2.

**What is currently known:** A trace-derived historical subtotal is about $0.20 for records with reported costs, but many records have no recorded cost. The selected materials draft reports $0.004728 in model costs. These are narrow recorded model subtotals, not provider-billing reconciliation, a per-class forecast, or total project cost. Misconception analysis uses local inference, which has no direct API fee in that trace but still consumes hardware, energy, latency, and maintenance. Tutor model costs are not recorded in the supplied trace export.

**What remains to measure:** No supported manual-versus-system task-time comparison for both phases was found. Before presenting a productivity claim, compare the same source/task manually and with AgenticTA, including wait time that blocks work, teacher review, corrections, recurring administration, and setup. Repeat at least three comparable tasks if possible and report sample size/range. For Phase 1, include preparation, labeling/extraction, indexing and retrieval errors. For Phase 2, include provider/local inference, retries, review, correction risk, onboarding and disruption.

**Balanced benefits and risks:** Phase 1 can reduce time spent locating relevant sources but may mislabel or retrieve an irrelevant source. Phase 2 can speed preparation and connect learning signals to a targeted draft, but requires review, can generate incorrect content, and can create misleading recommendations. Human review is a real cost and a risk control. Include these for both phases, and distinguish measured time/money from assumptions.

**Evidence:** `docs/demo/langsmith-evidence-report.md` for trace cost coverage; `docs/project-completion-and-presentation-plan.md` for a worksheet and formulas. The worksheet is a plan, not completed cost-benefit results.

### 9. Presentation clarity and time management — 10 points

**What the rubric rewards:** An accessible narrative that fits the ten-minute window and works for industry professionals.

**Presentation status:** The team has already presented in class. The project plan contains a suggested ten-minute outline, but the final deck, actual timing, and delivery were not supplied with the project files. Use the team's actual slides or notes if the final submission needs a record of how the presentation addressed this criterion.

**For final materials:** If including presentation evidence, retain the delivered deck or a brief team summary. Note the actual duration and any use of live, prerecorded, scripted, or synthetic content only when known. A backup recording is no longer a presentation-preparation task.

**Evidence:** `docs/project-completion-and-presentation-plan.md`; `docs/demo/README.md`; `docs/demo/langsmith-evidence-report.md` are plans and evidence inventories. The fact that the presentation occurred is based on the user's update; no deck or recording was available here to inspect.

### 10. Q&A handling — 5 points

**What the rubric rewards:** Direct answers from the team, with members able to defend design choices and no one going silent.

**Q&A status:** The team has already completed the class Q&A. The question list below can help the team document or reflect on the discussion; it is not a request to rehearse a future Q&A.

Likely questions include: Why an agent here? Why not use a model for filing/date calculations? How does the approval gate work? What if the generated content is wrong? Does this improve learning? Why trust a misconception recommendation? How much does a class cost? What happens when a provider fails? Where does student data go? What is unfinished?

**Answer with evidence:** Use the Library evaluation for retrieval; the three linked materials traces for tool use and approval; the 26.015-second trace for aggregated misconception metrics; the two games error traces for failure handling; and the cost coverage table for cost limits. State plainly that learning gains have not been established and that the traces include synthetic/historical development evidence.

**Evidence:** `docs/project-completion-and-presentation-plan.md` contains anticipated questions and suggested ownership, not a record of the questions actually asked or answers given. The user reports that the Q&A took place; its quality cannot be assessed from the available files.

## Rubric narrative reference

The sequence below summarizes the rubric story for reference against the presentation the team delivered. It can also help align the matrix and written final pieces:

1. **Context:** One teacher, one concrete course-preparation problem, one clear example.
2. **Choice:** Show the completed team matrix and explain why its winner fits; if retrospective, say so.
3. **Foundation:** Demonstrate one useful Library search and summarize the 32-file/25-query result.
4. **Architecture:** Explain why filing is fixed and where tool selection/action-taking enters Phase 2.
5. **Action and control:** Show the materials agent inspect sources, create a draft, pause for review, and apply only after approval.
6. **Evidence and limits:** Give sample/latency details, include at least one failure/withheld result, and distinguish synthetic rehearsal from measured outcomes.
7. **Economics:** Present known recorded model cost separately from unmeasured human time and full operating costs in both phases.
8. **Next steps:** Name several non-hosting extensions and close with what the current prototype does and does not establish.

## Handoff checklist for the team

- [ ] Read the attached instructor rubric included with this package.
- [ ] Complete the opportunities matrix in the instructor's required format; label retrospective analysis accurately.
- [ ] Align the matrix and final written pieces with what the team actually presented.
- [ ] Verify any LangSmith traces cited in the final submission and keep synthetic activity labeled.
- [ ] Add the cost/time measurements the team actually has; mark unknowns and assumptions.
- [ ] Use a human review standard for educational content and report known failures honestly.
- [ ] If documenting the presentation/Q&A, use the delivered slides or team notes rather than the planned outline as proof of what happened.

## Package contents

- `AgenticTA_Rubric_Fulfillment_Guide.md` — this criterion-by-criterion explanation and team handoff guide.
- `IS_590_Group_Presentation_Grading_Rubric.docx` — a copy of the supplied rubric for shared reference.
- `LangSmith_Evidence_Report.md` — the project's readable interpretation of the export.
- `LangSmith_Export_Full.zip` — the complete local LangSmith export ZIP, containing the six agent projects' trace files.

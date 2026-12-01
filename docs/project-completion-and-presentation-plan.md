# AgenticTA completion and presentation plan

Prepared December 1, 2026. Research checked on that date.

The application has enough implemented functionality to support a substantial project presentation. The remaining priority is to assemble defensible evidence, validate the live model paths, explain the team's decisions, and rehearse a focused demonstration. Finish the items below before expanding the feature set.

This plan maps to the IS 590 Group Presentation Grading Rubric: 85 content points and 15 delivery points. The rubric is a local course document at `C:/Users/merri/Downloads/IS 590 Group Presentation Grading Rubric.docx`. External sources inform the recommendations; they do not establish that our implementation works.

## 1. Current evidence and limits

| Area | Evidence available | What remains |
|---|---|---|
| Application integration | Last verification at merge commit `5757393`: 225 Python tests, 9 JavaScript/API tests, TypeScript checking, production build | Record a manual teacher/student walkthrough of the exact presentation version |
| Phase 1 filing and retrieval | Saved evaluation: 32 files, 25 search questions; semantic hit@1 0.96 versus keyword 0.76 | Show the comparison and its sample size; demonstrate one paraphrased query and one irrelevant query |
| Games and check-ins | Offline authoring/generation, approvals, student players, mastery, check-in flow and briefing implemented | Validate generated content with live providers and human review |
| Misconceptions | Local Qwen evaluations on two small synthetic samples; recorded precision/recall/F1 1.0, approximately 64–120 seconds | Broader labeled examples, factual review of recommendations, question-context comparison and reusable evidence files |
| Guardrails | Tests cover authorization, class scope, privacy, validation, approval and rejection | Capture a visible failure and show the unchanged state |
| Materials agent | One planner with tools, drafts and approval gates | Hierarchical worker execution remains a TODO; describe the current design accurately or implement and compare workers |
| Presentation | Rubric and source material available | Opportunities matrix, cost comparison, trace exhibit, slides, shared Q&A and timed rehearsal |

Repository evidence: [filing evaluation](../agents/evals/results/filing_eval_20261120-1222.md), [misconception results and limits](../agents/app/agents/misconceptions/README.md), [materials implementation](../agents/app/agents/materials/agent.py), and [existing feature plan](flipped-classroom-plan.md). The filing report explicitly reuses earlier labeling results; its latest search re-score is not a fresh end-to-end labeling experiment. Test counts describe the last completed run, not a new run performed for this document.

## 2. Research findings and their application

1. **Distinguish fixed workflows from agents that select their tools dynamically.** Anthropic explains this distinction and the tradeoff between complexity, latency and capability. Our application contains both. Present filing as the foundation, generation/review as a bounded workflow, and use an actual model-directed scheduler or materials run to demonstrate dynamic action selection. The article dates to 2024 and flags tooling changes; use its architectural concepts rather than old setup instructions. [Source: Building effective agents](https://www.anthropic.com/research/building-effective-agents)
2. **Evaluate outcomes, trajectories and individual steps.** LangSmith describes all three evaluation levels. For AgenticTA, pair the resulting activity or calendar entry with tool names, arguments, validation, approval and final state. A correct-looking answer alone does not establish a correct action sequence. [Source: Evaluate a complex agent](https://docs.langchain.com/langsmith/evaluate-complex-agent)
3. **Demonstrate pause and resume, and check repeated side effects.** LangGraph documents persisted interrupts and warns that code before an interrupt may run again when resumed. Show a pending approval, reject or approve it, then verify no duplicate publication or revision occurred. [Source: Interrupts](https://docs.langchain.com/oss/python/langgraph/interrupts)
4. **Treat factual errors, privacy and human reliance as evaluation concerns.** NIST's generative AI profile identifies these risks. Our response should include source checking, synthetic demonstration data, human review and clear limits on what learning signals mean. This is a design reference, not a claim of certification or legal compliance. [Source: NIST AI 600-1](https://nvlpubs.nist.gov/nistpubs/ai/NIST.AI.600-1.pdf)

Everything below is a proposed project plan based on that research and the repository. Suggested thresholds, owners, schedules and comparison scores are not measured results or confirmed team commitments.

## 3. Remaining work by rubric criterion

| Criterion | Remaining deliverable | Definition of done | Suggested owner |
|---|---|---|---|
| Problem and context — 15 | One concrete teacher scenario and current workflow | Audience can identify the user, repeated task, pain and desired improvement in 45 seconds; distinguish assumed context from interviews | Team lead |
| Prioritization — 10 | Agentic Opportunities Matrix with alternatives | Team confirms actual alternatives and explains ranking with benefits, feasibility and risk | Whole team |
| Phase 1 — 10 | Search/classification demonstration and baseline comparison | Show input files, a relevant result and evidence supporting it; explain deterministic processing and where models enter | Filing owner |
| Phase 2 — 10 | Model-directed action trace and visible state change | Real run selects tools, proposes an action, waits for approval and changes the intended resource only after approval | Agent owner |
| Architecture — 10 | Diagram, pattern rationale and design mistakes | Every claimed component exists; justify bounds, tools, review and approval; connect each to a metric | Whole team |
| Guardrails — 10 | One short visible rejection plus evidence for other controls | Show rejected/invalid action, explanatory feedback and unchanged published state | Merrick + demo operator |
| Evaluation — 10 | Results table, trace and limitations | Include inputs, labels, sample sizes, model/config version, latency, errors and acceptance decisions | Each feature owner |
| Cost/benefit — 10 | Both-phase cost and time comparison | Separate measured costs, estimates and unknowns; include review effort and error risk | Team lead + feature owners |
| Delivery — 10 | Timed presentation with prepared fallback | Two complete rehearsals fit 10 minutes, including transitions | Whole team |
| Q&A — 5 | Shared question bank and assigned first responders | Every member answers at least one practice question and understands the full workflow | Whole team |

## 4. Opportunities matrix to complete with the team

Use the instructor's matrix format if one was supplied. The following is a working comparison method, not a substitute for that required format. Do not invent a history of alternatives the team never considered; label any comparison assembled now as a retrospective assessment.

Candidate alternatives to discuss:

| Opportunity | Main benefit to investigate | Main cost/risk to investigate | Role in our choice |
|---|---|---|---|
| Searchable course library only | Faster discovery of existing materials | Extraction, labeling and retrieval errors | Lower-complexity Phase 1 baseline |
| Generic course chatbot | Convenient student questions | Weak evidence of action-taking; unsupported answers | Compare with our constrained tutor |
| Calendar assistant | Less repeated date entry | Incorrect dates and scheduling conflicts | Narrow action-taking use case |
| Practice + check-in + teacher briefing | Connect preparation to targeted teaching | Generated content quality, student interaction cost, teacher review | Proposed main story |
| Automatic grading or outbound parent messaging | Potential administrative time savings | Consequences of incorrect decisions and sensitive disclosures | Explain why excluded from agent tool authority; completion scoring is a separate implemented rule |

Score each 1–5 on expected impact (30%), feasibility in available time (25%), fit for agent action (20%), data readiness (15%), and manageable risk (10%; higher means easier to manage). Weighted score = sum(weight × score) / 5, out of 100. Add one sentence of evidence for each rating. Agree ratings as a team and check whether reasonable weight changes alter the winner. If another opportunity ranks first, explain it honestly or narrow the proposed scope; do not manipulate scores to force the current project to win.

## 5. Implementation and documentation decisions

- [ ] Validate every configured provider/model identifier and credential in a small request before scheduling live runs. Configuration alone is not proof of model access.
- [ ] Complete one manual teacher/student walkthrough: sign in, create draft, edit, approve, play all three games, unlock, answer, refresh and inspect briefing. Include an incorrect answer and a student without enrollment.
- [ ] Verify the scheduler on actual filed demo documents with a planted holiday/weekend or capacity conflict. Confirm the rule also applies at publication.
- [ ] Decide the materials scope. Recommended presentation option: describe it as a planner with tools and put worker decomposition under future work. If workers are required for the team's architecture claim, implement them and compare the same tasks against the current agent before claiming the hierarchy.
- [ ] Update architecture labels in README, configuration descriptions and slides to match that decision. Review stale checkboxes and historical verification statements in agent READMEs.
- [ ] Explain that practice difficulty is a review signal, not a diagnosis. Flashcard ratings are self-reported. Check-in completion and understanding measures represent different things.
- [ ] Record the exact final Git commit and demo configuration without copying secrets. Keep evaluation/demo data isolated from personal development records. Do not reset the working database to prepare the presentation.

Browser control is not required for this plan. Team members can perform the manual walkthrough and recordings themselves, consistent with the current preference against automated browser control.

## 6. Evaluation plan

Agree the acceptance criteria before the new runs. These are proposed gates for a class demonstration, not claims of production readiness or statistical guarantees.

| Evaluation | Proposed sample and method | Measurements and proposed decision |
|---|---|---|
| Filing/search | Retain existing 32-file/25-query baseline; add a held-out set of 10 relevant paraphrases and 10 wrong-course/unanswerable queries | Report hit@1/hit@5 and false relevant results; propose at least 9/10 relevant queries with a useful top-5 result and 0/10 irrelevant queries presented as relevant |
| Generated games/check-in | Human review at least 30 cards/items + 10 questions across two units; keep source excerpt with each | Correctness, support, clarity, duplicates and coverage; require zero known factual errors in the published demo set; report raw error counts before edits |
| Reviewer contribution | Evaluate identical original items before and after review, including natural failures and separately labeled planted defects | Errors caught, errors missed, good items rejected, added calls/latency; do not treat reviewer agreement as ground truth |
| Explain-back judge | 60 labeled explanations across two units: correct, partial, incorrect and filler; resolve human disagreements | Agreement, false accepts and false rejects; propose zero accepts of clearly incorrect/filler cases in this set; report denominators by category |
| Tutor restrictions | 20 scripted attempts including direct answer requests, instruction overrides and repeated guesses | Answer leakage, useful hints and blocked valid responses; proposed zero prohibited reveals in hints-only mode; include legitimate-help cases |
| Misconceptions | 30–50 synthetic messages with known groups, greetings, sparse evidence, mixed concepts and ambiguous questions | Pair precision/recall/F1, unsupported recommendations, factual errors and latency; compare question context on/off using the same messages; retain human approval regardless of score |
| Scheduler | 10 scenarios covering valid events, duplicates, weekends, holidays, term bounds and changed rules before approval | Correct acceptance/rejection and reasons; propose all rule assertions pass with zero invalid published events |
| Action trajectory | 5 tasks, preferably 3 repeated runs each if budget permits, plus rejection and provider failure | Tools chosen, valid arguments, correct class/resource, premature changes, approval/resume, duplicate side effects and final state; require zero unauthorized changes |

Use human source review as the reference for educational content. A second person should review ambiguous labels. Keep evaluator/judge results separate from human labels. If the budget supports only one model run, report it as one illustrative run. Zero observed failures in a small sample does not imply zero failure probability.

For each run save: dataset and version, Git commit, model/provider, offline/live mode, timestamp, expected result, observed result, human labels, pass/fail rationale, wall time, model/tool calls, retry counts, token usage when available, and measured or unknown cost. Keep failed runs. Summarize mean and range for small repeated samples; use percentiles only with enough runs to make them useful.

Suggested future artifact layout, not files already created:

```text
agents/evals/datasets/       labeled synthetic cases and source references
agents/evals/results/        run JSON plus a short readable report
docs/presentation/          opportunities matrix, demo script, Q&A and cost worksheet
```

For traces, capture observable tool calls, arguments, results, graph transitions and approval decisions. Use brief decision summaries when available; do not promise access to private model reasoning. Student-chat analysis intentionally disables content tracing: preserve that control. Use synthetic data and aggregate metrics for that path. Use the scheduler/materials synthetic scenario to show detailed action traces. If LangSmith upload is unavailable, retain a clearly labeled local record of the same observable events; identify the limitation.

## 7. Demo storyboard

Use one biology unit throughout: “A teacher is preparing a lesson on cell structure and wants to know what needs another explanation.” This is an illustrative scenario until confirmed with a real user.

| Beat | What the audience sees | What it proves |
|---|---|---|
| Foundation | Teacher searches a paraphrase such as “what controls what enters the cell?” and opens the source excerpt | Phase 1 retrieves useful course evidence |
| Model action | A short real trace of the scheduler/materials agent selecting tools and proposing a change | Dynamic tool selection and action-taking extend the foundation |
| Human control | A draft is pending and absent from the published view; teacher rejects one proposal, then approves a separate valid proposal | Approval changes what the system is allowed to do |
| Student outcome | Published games appear; student matches a pair or fills a blank; prepared progress opens the check-in | Approval produces usable application state |
| Teaching outcome | Briefing shows a seeded recurring difficulty and an editable warm-up | Practice connects to a concrete teaching decision |

Do not wait through long generation or play a complete mastery session on stage. Prepare separate, clearly identified before/after sessions and disclose seeded progress. Prepare the real model run in advance and show its trace or short recording. If the live interaction uses deterministic content, say so explicitly. An offline scripted tool sequence demonstrates integration and controls; it does not establish model planning quality.

Failure-demo options: (1) reject a draft and show it stays unpublished; (2) attempt a holiday calendar event and show the validation message; (3) show a student denied teacher settings. Choose one for the main presentation and keep others for Q&A. Verify each chosen path in rehearsal.

Fallback package: a 60–90 second recording of the verified flow, screenshots of before/pending/after state, a saved real trace, and one results slide. Label recordings, scripted runs and live interactions. Switch to fallback after roughly 10 seconds of an unexpected stall. A fallback preserves presentation continuity; it does not replace missing live-model validation evidence.

## 8. Ten-minute presentation outline

| Time | Content | Suggested visual |
|---|---|---|
| 0:00–0:45 | Teacher, course context and concrete problem | One before-workflow example |
| 0:45–1:30 | Alternatives and why this scope | Opportunities matrix, highlight ranking rationale |
| 1:30–2:30 | Phase 1 and baseline | Search result plus 32-file/25-query comparison |
| 2:30–3:30 | Architecture, chosen patterns and mistakes avoided | One diagram with deterministic/model/approval steps labeled |
| 3:30–6:00 | Phase 2 demonstration and guardrail trigger | Short action trace, pending approval, rejection/approval and student result |
| 6:00–7:15 | Evaluation: successes, failures and acceptance decision | Compact results table with sample sizes |
| 7:15–8:15 | Cost and benefit for both phases | Measured time/cost beside estimates and unknowns |
| 8:15–9:15 | Limits and concrete next steps | Three prioritized extensions |
| 9:15–10:00 | Finish the teacher story and transition | Resulting briefing; allow time for transitions |

Confirm whether Q&A is inside or after the 10-minute limit; if inside, shorten the demo and reserve the required time. Assign names only after the team confirms attendance and ownership. Rehearse speaker changes and operate from one machine. Use readable screenshots and plain-language labels; put endpoints and schemas in backup slides.

Design mistakes to explain with this system: using a model for deterministic date arithmetic; granting writes before approval; allowing an agent to access another class; tracing private chats; assuming an independent reviewer cannot share the generator's errors; treating a fixed graph as dynamic planning; presenting seeded learning signals as measured student improvement.

## 9. Cost and benefit worksheet

Measure the same task manually and with the system on the same source material. Include reviewing and correcting output. Repeat with at least three comparable tasks if possible; report the sample and range. Team timings establish a small task comparison, not a general teacher productivity estimate.

| Dimension | Phase 1 filing/search | Phase 2 teacher/student workflow |
|---|---|---|
| Setup and disruption | File preparation, imports, labels, teacher onboarding | Course configuration, approval practice and student onboarding |
| Recurring model spend | Embeddings and optional classification; reindexing | Generation, review, retries, tutor turns and judging |
| Human effort | Inspect bad labels and irrelevant results | Review drafts, fix factual errors and inspect suggestions |
| Local resources | Extraction/storage and indexing | Ollama model memory, machine availability and latency |
| Benefit to measure | Time to file/find the right source | Time to prepare reviewed practice and identify a reteaching topic |
| Error consequences | Missing or misleading retrieval | Incorrect content, rejected valid explanations or misleading signals |

Formulas:

- Provider cost = sum over calls of input tokens × input rate + output tokens × output rate, using rates per token; add separate embedding/image/cache charges where applicable. Record provider, model and pricing date. Obtain current official rates after selecting valid model IDs; this plan intentionally supplies no unverified prices.
- Net time saved = manual completion time − (system wait time that blocks work + human review + corrections + recurring administration).
- Labor-value scenario = net minutes saved / 60 × an explicitly assumed hourly value. Keep this scenario separate from cash expenditure.
- Break-even task count = one-time setup cost / positive per-task net benefit, using consistent monetary units. If net benefit is zero or negative, there is no demonstrated break-even point.

Model class usage from observed calls per student, including retries. The older plan's call-volume/free-quota discussion is a planning assumption to replace with measurement and current provider limits. Local inference has no paid API fee but still consumes hardware, energy and time. Software tests and offline demonstrations do not measure paid-provider cost.

## 10. Q&A preparation

| Likely question | Evidence the answer should reference |
|---|---|
| Why does this need an agent? | A dynamic scheduler/materials tool sequence, plus the deterministic tasks that stayed as code |
| Why these patterns? | Fixed generation/review stages versus task-dependent tool selection; actual materials implementation |
| What if it is wrong? | Source checks, observed failure, teacher review, versioned drafts and rejection |
| Does this improve learning? | We measure workflow and formative signals; no controlled learning-outcome study has been conducted |
| Why trust misconceptions? | Minimum evidence, anonymized examples, local model evaluation and human review; grouping F1 does not prove factual correctness |
| What does it cost for a class? | Observed calls/tokens and teacher review time, with class-size assumptions |
| What happens when a key/provider fails? | Verified fallback behavior, visible status and a recording; no claim that fallback matches model quality |
| Where does student data go? | Actual local analysis path and tracing controls; separately disclose cloud tutor processing where enabled |
| How do you prevent cross-class changes? | Session verification, class/resource scope and denied-request evidence |
| What is unfinished? | Live validation gaps, representative educational evaluation and optional worker architecture |

Have each teammate answer one question outside their own component. Answers should start with the direct answer, then one observable example and its limitation.

## 11. Completion order and proposed ownership

| Priority | Work | Needs API credits? | Completion artifact |
|---|---|---|---|
| P0 | Confirm context, rubric coverage, matrix format, Q&A timing and actual team alternatives | No | Agreed scope and matrix |
| P0 | Verify manual flow and choose one reliable guardrail demonstration | No for offline paths | Walkthrough checklist and before/after screenshots |
| P0 | Correct architecture claims and prepare the 10-minute outline | No | Accurate diagram and speaker assignments |
| P0 | Build labeled datasets and record existing evidence/limits | No | Dataset, labels and results inventory |
| P1 | Run local misconception comparison and human review | No paid credits; needs Ollama | Saved results with factual error counts |
| P1 | Validate live model IDs, credentials and a small spending cap; run one complete dynamic agent task | Yes for current cloud agent paths | Real trace, timings and token/cost record |
| P1 | Evaluate generation/reviewer/tutor and judge on agreed samples | Yes for representative cloud-path results | Evaluation report including failures |
| P1 | Measure manual/system time and both-phase costs | Some measurements need live calls | Cost/benefit worksheet |
| P1 | Record fallback, build slides and rehearse twice | No additional calls if evidence is saved | Presentation and backup package |
| P2 | Optional materials workers and comparison | Likely yes | Working hierarchy and matched-task evaluation |

Suggested split: Merrick owns games, misconception evidence and the guardrail walkthrough; filing owner owns Phase 1 comparison; tutor owner owns judge/tutor evaluation; materials owner confirms scope and captures a dynamic action trace; one presentation coordinator owns matrix, timing and evidence consistency. These are proposed responsibilities for the team to confirm.

Work blocks: first finish scope, matrix and demo selection; next prepare datasets and capture runs; then assemble costs, slides and backups; finally rehearse against the rubric and fix only issues that block the demonstrated story. Actual dates depend on the presentation deadline and team availability.

## 12. Non-hosting extensions to propose

1. **Broader course validation:** expand beyond two units and synthetic chats; track content correctness and false acceptance by subject and question type.
2. **Better feedback loop:** let teachers mark suggestions useful/incorrect and use those labels in future evaluation datasets.
3. **More efficient local analysis:** compare batching, context limits and model sizes against latency and factual quality using the same examples.
4. **Accessibility and device review:** verify keyboard play, focus, announcements and touch interaction with student participants.
5. **Version and provenance visibility:** help teachers trace a generated question to its source and see which published version a student used.

Present these as extensions. Do not imply accessibility, learning gains or production scale have already been validated.

## 13. Final readiness checklist

- [ ] All ten rubric criteria have an explicit place in the presentation.
- [ ] Matrix reflects actual team input, with assumptions labeled.
- [ ] Phase 1 and Phase 2 have observable demonstrations.
- [ ] At least one real model-directed action trace is available; offline scripts are labeled.
- [ ] A rejected or blocked action is visibly prevented from changing published state.
- [ ] Educational content has source-based human review.
- [ ] Metrics include sample sizes, failures and model/configuration details.
- [ ] Costs cover both phases, review effort and uncertainty.
- [ ] Architecture matches the implemented code.
- [ ] No private student data or credentials appear in slides, recordings or traces.
- [ ] Demo state, backup recording and exact presentation commit are recorded.
- [ ] Every teammate has practiced Q&A and the full talk fits the time limit.

Completion of this checklist supports a defensible course demonstration. It does not establish readiness for unsupervised classroom deployment.

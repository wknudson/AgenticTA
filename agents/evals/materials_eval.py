"""Materials-update evaluation: planner + editors (workers) vs planner-does-everything (solo).

    npm run eval:materials                          both modes, every case, auto-approve
    npm run eval:materials -- --modes workers       just one mode
    npm run eval:materials -- --cases move-quiz     just one case
    npm run eval:materials -- --repeat 3            run each case/mode 3 times (variance)
    npm run eval:materials -- --prices 3,15,0.2,0.8 planner in/out, editor in/out ($ per 1M tokens) -> cost column
    npm run eval:materials -- --ai-labels           file the course with Gemini labels + embeddings (uses Google quota)

Uses REAL models (materials agent's ANTHROPIC_API_KEY + OPENAI_API_KEY) on its own database in
evals/.cache_materials/, never your dev data.  Every run starts from the same freshly filed
sample course (Biology, class 3), approves every change the agent asks for (like a teacher who
says yes to everything), then grades the resulting library:

    files     did it change exactly the documents it should?  (recall, and unexpected changes)
    content   do the changed documents say the right thing?    (required / forbidden text, nothing lost)
    dates     did assignment due dates move correctly?
    cost      planner and editor tokens, model calls, wall time (LangSmith has the $ per run;
              filter project agentic-ta-materials by tag mode:workers / mode:solo)

Writes evals/results/materials_eval_<timestamp>.md (+ .json) for the write-up.
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import sqlite3
import sys
import time
import uuid
from datetime import datetime
from pathlib import Path
from statistics import mean

HERE = Path(__file__).resolve().parent
AGENTS = HERE.parent
REPO = AGENTS.parent
SAMPLE = AGENTS / "sample_data" / "biology_course"
CACHE = Path(os.getenv("AGENTICTA_MATERIALS_EVAL_CACHE") or HERE / ".cache_materials")
CLASS_ID = 3  # Biology Honors in the seed data

CASES = [
    {
        "id": "move-quiz",
        "instruction": "Push the Unit 3 quiz back one week.",
        "expect": {
            "Bio10_Syllabus_Fall2026.docx": {"contains": ["2026-11-19"], "absent": ["2026-11-12"]},
            "Course_Calendar_Fall2026.txt": {"contains": ["2026-11-19"], "absent": ["2026-11-12"]},
            "Unit3_Quiz_Cell_Energy.pdf": {"contains": ["2026-11-19"], "absent": ["2026-11-12"]},
        },
        "moved": ["2026-11-12"],
        "assignments": {"Unit 3 Quiz": "2026-11-19"},
    },
    {
        "id": "move-test-earlier",
        "instruction": "Move the Unit 4 genetics test one week earlier.",
        "expect": {
            "Bio10_Syllabus_Fall2026.docx": {"contains": ["2026-12-03"], "absent": ["2026-12-10"]},
            "Course_Calendar_Fall2026.txt": {"contains": ["2026-12-03"], "absent": ["2026-12-10"]},
        },
        "optional": ["Unit4_Test_Genetics_scanned.pdf"],  # a scan: only has text with --ai-labels
        "moved": ["2026-12-10"],
        "assignments": {},
    },
    {
        "id": "add-section",
        "instruction": ("Add a short section with two practice questions about fermentation at the end of the "
                        "Cellular Respiration notes."),
        "expect": {"Cellular_Respiration_Notes.docx": {"contains_ci": ["ferment"], "grows": True}},
        "moved": [],
        "assignments": {},
    },
]


# ---------------------------------------------------------------- setup (before importing the app)
def prepare_env(ai_labels: bool) -> None:
    CACHE.mkdir(parents=True, exist_ok=True)
    os.environ["SQLITE_DB_PATH"] = str(CACHE / "work.sqlite")


def no_filing_ai() -> None:
    """Heuristic labels + keyword-only search, so the eval spends nothing on Google."""
    from app.agents.filing import pipeline
    import app.shared.embeddings as emb
    import app.shared.library as lib

    pipeline._labeler_chain = lambda: []  # type: ignore[assignment]
    emb.get_embedder = lambda: None  # type: ignore[assignment]
    lib.get_embedder = lambda: None  # type: ignore[assignment]


def build_pristine(ai_labels: bool) -> Path:
    """File the sample course once into a pristine DB; every run starts from a copy of it."""
    pristine = CACHE / f"pristine{'-ai' if ai_labels else ''}.sqlite"
    if pristine.exists():
        return pristine
    work = Path(os.environ["SQLITE_DB_PATH"])
    for p in (work, work.with_name(work.name + "-wal"), work.with_name(work.name + "-shm")):
        p.unlink(missing_ok=True)
    conn = sqlite3.connect(work)
    for name in ("schema.sql", "seed.sql"):
        conn.executescript((REPO / "backend" / "db" / name).read_text(encoding="utf-8"))
    conn.execute("INSERT INTO assignments (class_id, assignment_name, type, max_points, due_date) "
                 "VALUES (?, 'Unit 3 Quiz', 'quiz', 30, '2026-11-12T23:59:00.000Z')", (CLASS_ID,))
    conn.commit()
    conn.close()

    import mimetypes

    from app.agents.filing import pipeline
    from app.shared.db import init_db

    init_db()
    names = sorted(p.name for p in SAMPLE.iterdir() if p.is_file())
    names.sort(key=lambda n: (not any(w in n.lower() for w in ("syllabus", "calendar")), n))
    for n in names:
        data = (SAMPLE / n).read_bytes()
        pipeline.ingest(CLASS_ID, n, data, mimetypes.guess_type(n)[0])
        print(f"  filed {n}", flush=True)
    from app.shared.db import connect
    with connect() as c:
        c.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    shutil.copy(work, pristine)
    return pristine


def reset_to(pristine: Path) -> None:
    work = Path(os.environ["SQLITE_DB_PATH"])
    for p in (work.with_name(work.name + "-wal"), work.with_name(work.name + "-shm")):
        p.unlink(missing_ok=True)
    shutil.copy(pristine, work)


# ---------------------------------------------------------------- one run
def run_case(case: dict, mode: str) -> dict:
    from app.agents.materials.agent import record_run
    from app.agents.materials.router import _execute, run_detail
    from app.shared import approvals

    thread_id = f"materials-eval-{uuid.uuid4().hex[:10]}"
    record_run(thread_id, CLASS_ID, case["instruction"], mode)  # type: ignore[arg-type]
    t0 = time.perf_counter()
    error = None
    try:
        res = _execute(thread_id, CLASS_ID, case["instruction"], mode)
        rounds = 0
        while res.get("status") == "waiting_for_approval" and rounds < 6:
            rounds += 1
            nxt = None
            for group in res["approval_groups"]:
                rows = [a for a in approvals.list_approvals(class_id=CLASS_ID, status="pending", agent="materials")
                        if a["group_id"] == group]
                for r in rows:
                    nxt = approvals.decide(r["approval_id"], "approve", decided_by="eval").get("result") or nxt
            if nxt is None:
                break
            res = nxt
    except Exception as e:  # noqa: BLE001
        error = f"{type(e).__name__}: {e}"
    wall = time.perf_counter() - t0
    detail = run_detail(thread_id)
    return {"thread_id": thread_id, "wall_s": round(wall, 1), "error": error, "detail": detail,
            "grade": grade(case, detail)}


def current_texts() -> dict[str, str]:
    """root original_name -> text of the CURRENT version."""
    from app.agents.materials.documents import full_text
    from app.shared.db import connect

    with connect() as conn:
        rows = conn.execute(
            """SELECT f.file_id, COALESCE(r.original_name, f.original_name) AS root_name
               FROM library_files f LEFT JOIN library_files r ON r.file_id = f.version_of
               WHERE f.class_id = ? AND f.status IN ('filed', 'needs_review')""", (CLASS_ID,)).fetchall()
    return {r["root_name"]: full_text(r["file_id"]) for r in rows}


def grade(case: dict, detail: dict) -> dict:
    from app.shared.db import connect

    with connect() as conn:  # applied revisions -> the original file name of their document
        roots = {}
        for r in detail["revisions"]:
            if r["status"] != "applied":
                continue
            row = conn.execute("SELECT COALESCE(v.original_name, f.original_name) FROM library_files f "
                               "LEFT JOIN library_files v ON v.file_id = f.version_of WHERE f.file_id = ?",
                               (r["draft_file_id"],)).fetchone()
            roots[r["draft_file_id"]] = row[0]
    changed = set(roots.values())
    expected = set(case["expect"])
    optional = set(case.get("optional", []))
    texts = current_texts()

    checks, failures = 0, []
    for name, rule in case["expect"].items():
        text = texts.get(name, "")
        for s in rule.get("contains", []):
            checks += 1
            if s not in text:
                failures.append(f"{name}: missing '{s}'")
        for s in rule.get("contains_ci", []):
            checks += 1
            if s.lower() not in text.lower():
                failures.append(f"{name}: missing '{s}'")
        for s in rule.get("absent", []):
            checks += 1
            if s in text:
                failures.append(f"{name}: still has '{s}'")
        if rule.get("grows"):
            checks += 1
            if name not in changed:
                failures.append(f"{name}: not changed")
    # nothing lost: every original line that didn't mention a moved date is still there
    from app.agents.materials.documents import date_mentions
    pristine_texts = PRISTINE_TEXTS
    for name in changed:
        before, after = pristine_texts.get(name, ""), texts.get(name, "")
        keep = [ln for ln in before.split("\n") if ln.strip() and not any(date_mentions(ln, d) for d in case["moved"])]
        lost = [ln for ln in keep if ln not in after]
        checks += 1
        if lost:
            failures.append(f"{name}: {len(lost)} unrelated line(s) changed or lost, e.g. '{lost[0][:60]}'")
    with connect() as conn:
        for asg, want in case.get("assignments", {}).items():
            checks += 1
            due = conn.execute("SELECT due_date FROM assignments WHERE class_id = ? AND assignment_name = ?",
                               (CLASS_ID, asg)).fetchone()
            if not due or not (due[0] or "").startswith(want):
                failures.append(f"assignment '{asg}': due {due[0] if due else None}, wanted {want}")
    found = len(changed & expected)
    unexpected = sorted(changed - expected - optional)
    return {"files_expected": len(expected), "files_found": found, "unexpected_changes": unexpected,
            "checks": checks, "checks_passed": checks - len(failures), "failures": failures,
            "perfect": found == len(expected) and not unexpected and not failures}


PRISTINE_TEXTS: dict[str, str] = {}


# ---------------------------------------------------------------- report
def summarize(rows: list[dict], prices: list[float] | None) -> dict:
    out = {}
    for mode in sorted({r["mode"] for r in rows}):
        rs = [r for r in rows if r["mode"] == mode]
        u = [r["detail"]["usage"] for r in rs]
        s = {
            "runs": len(rs),
            "perfect": sum(r["grade"]["perfect"] for r in rs),
            "file_recall": round(sum(r["grade"]["files_found"] for r in rs) / max(1, sum(r["grade"]["files_expected"] for r in rs)), 3),
            "unexpected_changes": sum(len(r["grade"]["unexpected_changes"]) for r in rs),
            "check_pass_rate": round(sum(r["grade"]["checks_passed"] for r in rs) / max(1, sum(r["grade"]["checks"] for r in rs)), 3),
            "avg_wall_s": round(mean(r["wall_s"] for r in rs), 1),
            "avg_planner_in": round(mean(x["planner"]["input_tokens"] for x in u)),
            "avg_planner_out": round(mean(x["planner"]["output_tokens"] for x in u)),
            "avg_planner_calls": round(mean(x["planner"]["calls"] for x in u), 1),
            "avg_editor_in": round(mean(x["editor"]["input_tokens"] for x in u)),
            "avg_editor_out": round(mean(x["editor"]["output_tokens"] for x in u)),
            "avg_editor_jobs": round(mean(x["editor"]["calls"] for x in u), 1),
            "errors": sum(1 for r in rs if r["error"]),
        }
        if prices:
            pi, po, ei, eo = prices
            costs = [(x["planner"]["input_tokens"] * pi + x["planner"]["output_tokens"] * po +
                      x["editor"]["input_tokens"] * ei + x["editor"]["output_tokens"] * eo) / 1e6 for x in u]
            s["avg_cost_usd"] = round(mean(costs), 4)
        out[mode] = s
    return out


def write_report(rows: list[dict], summary: dict, args: argparse.Namespace) -> Path:
    stamp = datetime.now().strftime("%Y%m%d-%H%M")
    res_dir = HERE / "results"
    res_dir.mkdir(exist_ok=True)
    slim = [{k: v for k, v in r.items() if k != "detail"} | {"usage": r["detail"]["usage"],
            "output": r["detail"]["output"], "models": r["detail"]["usage"]["models"]} for r in rows]
    (res_dir / f"materials_eval_{stamp}.json").write_text(json.dumps({"summary": summary, "runs": slim}, indent=2))
    lines = [f"# Materials agent eval ({stamp})", "",
             f"Cases: {', '.join(sorted({r['case'] for r in rows}))} · repeat {args.repeat} · "
             f"labels: {'Gemini' if args.ai_labels else 'heuristic (no AI), keyword search'}", "",
             "| | " + " | ".join(summary) + " |", "|---|" + "---|" * len(summary)]
    keys = ["runs", "perfect", "file_recall", "unexpected_changes", "check_pass_rate", "avg_wall_s",
            "avg_planner_calls", "avg_planner_in", "avg_planner_out", "avg_editor_jobs", "avg_editor_in",
            "avg_editor_out", "avg_cost_usd", "errors"]
    for k in keys:
        if any(k in s for s in summary.values()):
            lines.append(f"| {k} | " + " | ".join(str(s.get(k, "")) for s in summary.values()) + " |")
    lines += ["", "## Runs", "", "| case | mode | perfect | files | checks | wall s | planner in/out | editor in/out | failures |",
              "|---|---|---|---|---|---|---|---|---|"]
    for r in rows:
        g, u = r["grade"], r["detail"]["usage"]
        fails = "; ".join(g["failures"] + [f"unexpected: {x}" for x in g["unexpected_changes"]] + ([r["error"]] if r["error"] else []))
        lines.append(f"| {r['case']} | {r['mode']} | {'yes' if g['perfect'] else 'no'} | {g['files_found']}/{g['files_expected']} | "
                     f"{g['checks_passed']}/{g['checks']} | {r['wall_s']} | {u['planner']['input_tokens']}/{u['planner']['output_tokens']} | "
                     f"{u['editor']['input_tokens']}/{u['editor']['output_tokens']} | {fails[:300]} |")
    path = res_dir / f"materials_eval_{stamp}.md"
    path.write_text("\n".join(lines) + "\n")
    return path


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--modes", default="workers,solo")
    ap.add_argument("--cases", default=",".join(c["id"] for c in CASES))
    ap.add_argument("--repeat", type=int, default=1)
    ap.add_argument("--prices", help="planner_in,planner_out,editor_in,editor_out in $ per 1M tokens")
    ap.add_argument("--ai-labels", action="store_true")
    args = ap.parse_args()
    prepare_env(args.ai_labels)
    sys.path.insert(0, str(AGENTS))

    from app.shared.agent_router import require_models
    from app.shared.llm import MissingApiKey
    try:
        require_models("materials", "planner", "editor")  # fail fast with a clear message
    except MissingApiKey as e:
        sys.exit(f"Can't run the eval: {e}")
    if not args.ai_labels:
        no_filing_ai()

    print("Preparing the eval library…", flush=True)
    pristine = build_pristine(args.ai_labels)
    reset_to(pristine)
    from app.shared.db import init_db
    init_db()
    PRISTINE_TEXTS.update(current_texts())

    prices = [float(x) for x in args.prices.split(",")] if args.prices else None
    wanted = set(args.cases.split(","))
    rows = []
    for case in [c for c in CASES if c["id"] in wanted]:
        for mode in args.modes.split(","):
            for i in range(args.repeat):
                reset_to(pristine)
                init_db()
                print(f"{case['id']} / {mode} / #{i + 1} …", end=" ", flush=True)
                r = run_case(case, mode)
                r.update(case=case["id"], mode=mode, attempt=i + 1)
                rows.append(r)
                g = r["grade"]
                print(f"{'PERFECT' if g['perfect'] else 'imperfect'} ({g['checks_passed']}/{g['checks']} checks, "
                      f"{r['wall_s']}s){' ERROR ' + r['error'] if r['error'] else ''}", flush=True)
    summary = summarize(rows, prices)
    path = write_report(rows, summary, args)
    print(json.dumps(summary, indent=2))
    print(f"\nReport: {path}")


if __name__ == "__main__":
    main()

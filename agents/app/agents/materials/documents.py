"""Deterministic document helpers for the materials agent (no model calls here).

    full_text(file_id)                 exact text of a filed document (chunk overlaps removed)
    apply_edits(text, edits)           find/replace edits -> new text, applied, failed (with why)
    check_revision(old, new, dates)    guardrail checks on the result -> (warnings, errors)
    side_by_side(old, new)             rows for the panel's side-by-side diff (with word highlights)
    write_docx(...)                    the new version as a .docx (edits the teacher's own .docx in place when possible)

Why edits instead of "rewrite the whole document": text the editor didn't touch stays
byte-for-byte identical, every change is visible as a small diff, and an edit that doesn't
match the document fails loudly instead of silently changing something else.
"""
from __future__ import annotations

import difflib
import re
from collections import Counter
from datetime import date
from pathlib import Path
from typing import Any

from app.shared.db import connect

# ---------------------------------------------------------------- full text
MIN_OVERLAP, MAX_OVERLAP = 16, 400


def _overlap(a: str, b: str) -> int:
    """Length of the longest prefix of b that is also a suffix of a (the filing chunker's overlap)."""
    for k in range(min(len(a), len(b), MAX_OVERLAP), MIN_OVERLAP - 1, -1):
        if a.endswith(b[:k]):
            return k
    return 0


def merge_chunks(rows: list[tuple[int | None, str]]) -> str:
    """Undo the filing chunker: chunks on the same page overlap by ~150 chars, pages don't."""
    pages: list[str] = []
    cur, cur_page = "", None
    for page, text in rows:
        if cur and page == cur_page:
            k = _overlap(cur, text)
            cur = cur + text[k:] if k else f"{cur}\n{text}"
        else:
            if cur:
                pages.append(cur)
            cur, cur_page = text, page
    if cur:
        pages.append(cur)
    return "\n\n".join(pages)


def full_text(file_id: int) -> str:
    """Exact text of one library version.

    Read straight from library_chunks because library.get_file_text() joins the overlapping
    chunks as-is (repeating ~150 chars at every chunk boundary), which an editor would copy.
    Versions written by this agent are stored as exact, non-overlapping slices that each end in
    whitespace (see split_exact).  The filing chunker strips its chunks, so if a version was
    re-chunked by the Library's reprocess, its chunks no longer end in whitespace and get the
    overlap-aware merge instead.
    """
    with connect() as conn:
        f = conn.execute("SELECT created_by FROM library_files WHERE file_id = ?", (file_id,)).fetchone()
        rows = conn.execute(
            "SELECT page, text FROM library_chunks WHERE file_id = ? ORDER BY chunk_idx", (file_id,)
        ).fetchall()
    if f is None:
        raise LookupError(f"file {file_id} not found")
    texts = [r["text"] for r in rows]
    if f["created_by"] == "agent:materials" and all(t[-1:].isspace() for t in texts[:-1]):
        return "".join(texts)
    return merge_chunks([(r["page"], r["text"]) for r in rows])


def split_exact(text: str, size: int = 1000) -> list[str]:
    """Chunks that concatenate back to `text` exactly, cut at line (else word) boundaries."""
    out, i = [], 0
    while i < len(text):
        if len(text) - i <= size:
            out.append(text[i:])
            break
        cut = text.rfind("\n", i, i + size)
        if cut <= i:
            cut = text.rfind(" ", i, i + size)
        if cut <= i:  # no break in the window: run on to the next whitespace (full_text relies on it)
            m = re.compile(r"\s").search(text, i + size)
            cut = m.start() if m else len(text) - 1
        cut += 1
        out.append(text[i:cut])
        i = cut
    return out


# ---------------------------------------------------------------- edits
POINTS_RE = re.compile(r"(\d+(?:\.\d+)?)\s*(?:points?|pts?\.?)(?![a-z])", re.IGNORECASE)


def points_values(s: str) -> Counter:
    return Counter(m.group(1) for m in POINTS_RE.finditer(s))


def _fuzzy_spans(text: str, find: str) -> list[tuple[int, int]]:
    """Matches of `find` that differ only in whitespace (line breaks, double spaces)."""
    words = find.split()
    if not words:
        return []
    pattern = r"\s+".join(re.escape(w) for w in words)
    return [m.span() for m in re.finditer(pattern, text)]


def apply_edits(text: str, edits: list[dict[str, Any]]) -> tuple[str, list[dict], list[dict]]:
    """Apply find/replace edits in order.  Returns (new_text, applied, failed).

    An edit fails (and is reported, never half-applied) when its `find` text isn't in the
    document, matches more than once without replace_all, or changes a point value.
    """
    applied, failed = [], []
    for e in edits:
        find, repl = e.get("find", ""), e.get("replace", "")
        replace_all = bool(e.get("replace_all"))
        if find == repl:
            failed.append({**e, "error": "find and replace are identical (nothing to change)"})
            continue
        if points_values(find) != points_values(repl):
            failed.append({**e, "error": "changes point values; agents may not change points or grades"})
            continue
        if not find.strip():  # append a new section at the end
            if not repl.strip():
                failed.append({**e, "error": "empty edit"})
                continue
            text = f"{text.rstrip()}\n\n{repl.strip()}\n"
            applied.append({**e, "matched": "append"})
            continue
        n = text.count(find)
        if n == 1 or (n > 1 and replace_all):
            text = text.replace(find, repl)
            applied.append({**e, "matched": "exact" if n == 1 else f"exact x{n}"})
            continue
        if n > 1:
            failed.append({**e, "error": f"appears {n} times; include more surrounding text, or set replace_all"})
            continue
        spans = _fuzzy_spans(text, find)
        if len(spans) == 1 or (spans and replace_all):
            for start, end in reversed(spans):
                text = text[:start] + repl + text[end:]
            applied.append({**e, "matched": "whitespace-insensitive"})
        elif spans:
            failed.append({**e, "error": f"appears {len(spans)} times; include more surrounding text, or set replace_all"})
        else:
            failed.append({**e, "error": "text not found in the document; copy it exactly"})
    return text, applied, failed


# ---------------------------------------------------------------- dates
_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September",
           "October", "November", "December"]
# One formatter per date style teachers use.  The offline editor keeps each style when it shifts a date.
DATE_STYLES = [
    lambda d: d.isoformat(),                               # 2026-11-12
    lambda d: f"{_MONTHS[d.month - 1]} {d.day}",           # November 12
    lambda d: f"{_MONTHS[d.month - 1][:3]}. {d.day}",      # Nov. 12
    lambda d: f"{_MONTHS[d.month - 1][:3]} {d.day}",       # Nov 12
    lambda d: f"{d.month:02d}/{d.day:02d}",                # 11/12 (zero padded)
    lambda d: f"{d.month}/{d.day}",                        # 11/12
]


def _form_regex(form: str) -> re.Pattern:
    return re.compile(rf"(?<![\w/-]){re.escape(form)}(?![\d])", re.IGNORECASE)


def date_mentions(text: str, iso: str) -> list[tuple[int, str]]:
    """[(style_index, matched_text)] for every way `iso` is written in text."""
    d = date.fromisoformat(iso)
    found, seen = [], set()
    for i, style in enumerate(DATE_STYLES):
        form = style(d)
        if form in seen:
            continue
        seen.add(form)
        for m in _form_regex(form).finditer(text):
            found.append((i, m.group(0)))
    return found


def shift_text_dates(text: str, date_changes: list[dict[str, str]]) -> list[dict[str, Any]]:
    """Deterministic edits that rewrite each old date as the new one, in the same style.
    The offline demo's 'editor' (no model), and handy for tests."""
    edits: list[dict[str, Any]] = []
    lines = text.split("\n")
    counts = Counter(lines)
    done: set[str] = set()
    for line in lines:
        if not line.strip() or line in done:
            continue
        new_line = line
        for ch in date_changes:
            old_d, new_d = date.fromisoformat(ch["old"]), date.fromisoformat(ch["new"])
            for style in DATE_STYLES:
                new_line = _form_regex(style(old_d)).sub(style(new_d), new_line)
        if new_line != line:
            done.add(line)
            edits.append({"find": line, "replace": new_line, "replace_all": counts[line] > 1,
                          "reason": "moved date"})
    return edits


# ---------------------------------------------------------------- guardrail checks
def check_revision(original: str, revised: str, date_changes: list[dict[str, str]]) -> tuple[list[str], list[str]]:
    """(warnings, errors).  Errors block the draft; warnings go to the planner and the teacher."""
    warnings, errors = [], []
    if revised == original:
        errors.append("no changes were made")
    if len(original) > 400 and len(revised) < 0.6 * len(original):
        errors.append(f"the revision is {len(revised)} characters, down from {len(original)}; "
                      "it would remove too much of the document")
    for ch in date_changes:
        before = date_mentions(original, ch["old"])
        if not before:
            continue
        still = date_mentions(revised, ch["old"])
        if still:
            warnings.append(f"{ch['old']} still appears as '{still[0][1]}'")
        if not date_mentions(revised, ch["new"]):
            warnings.append(f"the new date {ch['new']} doesn't appear in the revision")
    return warnings, errors


# ---------------------------------------------------------------- diffs
# Dates are one token, so "2026-11-12 -> 2026-11-19" highlights the whole date, not just "19".
_TOKEN_RE = re.compile(r"\d{4}-\d{2}-\d{2}|\d{1,2}/\d{1,2}(?:/\d{2,4})?|\s+|\w+|[^\w\s]")


def _inline(a: str, b: str) -> tuple[list[dict], list[dict]]:
    ta, tb = _TOKEN_RE.findall(a), _TOKEN_RE.findall(b)
    left, right = [], []
    for tag, i1, i2, j1, j2 in difflib.SequenceMatcher(None, ta, tb, autojunk=False).get_opcodes():
        if i2 > i1:
            left.append({"t": "".join(ta[i1:i2]), "c": tag != "equal"})
        if j2 > j1:
            right.append({"t": "".join(tb[j1:j2]), "c": tag != "equal"})
    return left, right


def side_by_side(a: str, b: str) -> dict[str, Any]:
    """{rows: [{kind, left, right}], stats}.  left/right = {no, segs: [{t, c(changed)}]} or None."""
    al, bl = a.split("\n"), b.split("\n")
    rows: list[dict[str, Any]] = []
    stats = {"changed": 0, "added": 0, "removed": 0}
    for tag, i1, i2, j1, j2 in difflib.SequenceMatcher(None, al, bl, autojunk=False).get_opcodes():
        if tag == "equal":
            for k in range(i2 - i1):
                seg = [{"t": al[i1 + k], "c": False}]
                rows.append({"kind": "equal", "left": {"no": i1 + k + 1, "segs": seg},
                             "right": {"no": j1 + k + 1, "segs": seg}})
            continue
        for k in range(max(i2 - i1, j2 - j1)):
            l = al[i1 + k] if i1 + k < i2 else None
            r = bl[j1 + k] if j1 + k < j2 else None
            if l is not None and r is not None:
                ls, rs = _inline(l, r)
                kind = "replace"
                stats["changed"] += 1
            else:
                ls = [{"t": l, "c": True}] if l is not None else None
                rs = [{"t": r, "c": True}] if r is not None else None
                kind = "delete" if r is None else "insert"
                stats["removed" if r is None else "added"] += 1
            rows.append({"kind": kind,
                         "left": {"no": i1 + k + 1, "segs": ls} if l is not None else None,
                         "right": {"no": j1 + k + 1, "segs": rs} if r is not None else None})
    return {"rows": rows, "stats": stats}


def unified_preview(a: str, b: str, max_lines: int = 40) -> str:
    """A short diff the planner can sanity-check without reading the whole document."""
    lines = list(difflib.unified_diff(a.split("\n"), b.split("\n"), "current", "draft", lineterm="", n=1))
    if len(lines) > max_lines:
        lines = lines[:max_lines] + [f"... ({len(lines) - max_lines} more diff lines)"]
    return "\n".join(lines)


# ---------------------------------------------------------------- .docx output
def _unit_text_row(row: Any) -> str:
    return " | ".join(c.text.strip() for c in row.cells)


def _set_paragraph_text(p: Any, old: str, new: str) -> None:
    """Replace inside one run when possible (keeps bold/italics); else collapse into the first run."""
    for run in p.runs:
        if old and old in run.text:
            run.text = run.text.replace(old, new)
            return
    full = p.text.replace(old, new) if old else new
    if not p.runs:
        p.add_run(full)
        return
    p.runs[0].text = full
    for run in p.runs[1:]:
        run.text = ""


def _insert_paragraph_after(p: Any, text: str) -> Any:
    from docx.oxml import OxmlElement
    from docx.text.paragraph import Paragraph

    new_p = OxmlElement("w:p")
    p._p.addnext(new_p)
    para = Paragraph(new_p, p._parent)
    if p.style is not None:
        para.style = p.style
    para.add_run(text)
    return para


def _docx_in_place(base: Path, edits: list[dict[str, Any]], dest: Path) -> bool:
    """Apply the same edits to the teacher's .docx so styles, tables and layout survive.
    Returns False (caller rebuilds instead) when an edit can't be mapped onto paragraphs/rows."""
    import docx

    doc = docx.Document(str(base))
    units: list[tuple[str, Any]] = [("p", p) for p in doc.paragraphs] + [
        ("row", r) for t in doc.tables for r in t.rows]

    def text_of(u: tuple[str, Any]) -> str:
        return u[1].text if u[0] == "p" else _unit_text_row(u[1])

    def edit_unit(u: tuple[str, Any], fl: str, rl: str) -> bool:
        kind, obj = u
        if kind == "p":
            _set_paragraph_text(obj, fl, rl)
            return True
        old_cells = _unit_text_row(obj).split(" | ")
        new_cells = _unit_text_row(obj).replace(fl, rl).split(" | ")
        if len(new_cells) != len(old_cells):
            return False
        for cell, o, n in zip(obj.cells, old_cells, new_cells):
            if o != n:
                paras = cell.paragraphs
                if o and o in paras[0].text:
                    _set_paragraph_text(paras[0], o, n)
                else:
                    _set_paragraph_text(paras[0], "", n)
                for extra in paras[1:]:
                    _set_paragraph_text(extra, "", "")
        return True

    for e in edits:
        if not e["find"].strip():
            for line in e["replace"].strip("\n").split("\n"):
                doc.add_paragraph(line)
            continue
        f_lines, r_lines = e["find"].split("\n"), e["replace"].split("\n")
        if len(r_lines) < len(f_lines):
            return False
        if e.get("replace_all"):
            # The text edit changed EVERY occurrence, so the .docx must too.
            if len(r_lines) != len(f_lines):
                return False
            for fl, rl in zip(f_lines, r_lines):
                if fl == rl or not fl.strip():
                    continue
                targets = [u for u in units if fl in text_of(u)]
                if not targets or not all(edit_unit(u, fl, rl) for u in targets):
                    return False
            continue
        last = None
        start = 0
        for fl, rl in zip(f_lines, r_lines):
            if not fl.strip():
                if rl.strip():
                    return False
                continue
            idx = next((i for i in range(start, len(units)) if fl in text_of(units[i])), None)
            if idx is None:
                idx = next((i for i, u in enumerate(units) if fl in text_of(u)), None)
            if idx is None:
                return False
            if fl != rl and not edit_unit(units[idx], fl, rl):
                return False
            last, start = units[idx], idx + 1
        extra_lines = r_lines[len(f_lines):]
        if extra_lines:
            if last is None or last[0] != "p":
                return False
            p = last[1]
            for line in extra_lines:
                p = _insert_paragraph_after(p, line)
    dest.parent.mkdir(parents=True, exist_ok=True)
    doc.save(str(dest))
    return True


def _docx_rebuild(text: str, dest: Path) -> None:
    """Plain but tidy .docx from text: '#' headings, '-' bullets, 'a | b' lines as tables."""
    import docx

    doc = docx.Document()
    lines = text.split("\n")
    first = next((ln for ln in lines if ln.strip()), "")
    i = 0
    while i < len(lines):
        line = lines[i]
        stripped = line.strip()
        if " | " in stripped:
            block = []
            while i < len(lines) and " | " in lines[i].strip():
                block.append([c.strip() for c in lines[i].strip().split(" | ")])
                i += 1
            cols = max(len(r) for r in block)
            table = doc.add_table(rows=len(block), cols=cols)
            table.style = "Table Grid"
            for r, cells in enumerate(block):
                for c, val in enumerate(cells):
                    table.cell(r, c).text = val
            continue
        if stripped.startswith("#"):
            level = min(len(stripped) - len(stripped.lstrip("#")), 3)
            doc.add_heading(stripped.lstrip("#").strip(), level=level)
        elif stripped[:2] in ("- ", "* ", "• "):
            doc.add_paragraph(stripped[2:], style="List Bullet")
        elif line == first and len(stripped) <= 90:
            doc.add_heading(stripped, level=1)
        else:
            doc.add_paragraph(line)
        i += 1
    dest.parent.mkdir(parents=True, exist_ok=True)
    doc.save(str(dest))


def write_docx(dest: Path, text: str, *, base: Path | None = None,
               edits: list[dict[str, Any]] | None = None) -> str:
    """Write the new version as .docx.  Returns 'preserved' (teacher's .docx edited in place)
    or 'rebuilt' (generated from text: PDFs, slides, text files, or edits too big to map)."""
    if base is not None and base.suffix.lower() == ".docx" and base.is_file() and edits:
        try:
            if _docx_in_place(base, edits, dest):
                return "preserved"
        except Exception:  # a malformed .docx must never block the revision; rebuild instead
            pass
    _docx_rebuild(text, dest)
    return "rebuilt"

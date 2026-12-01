-- Materials-update agent tables (owner: Logan).  Applied on startup (IF NOT EXISTS).
-- The documents themselves live in the shared library_files table as new versions;
-- these tables record what the agent did, so the panel can show it and the eval can measure it.

-- One row per teacher instruction.
CREATE TABLE IF NOT EXISTS materials_runs (
    thread_id   TEXT PRIMARY KEY,                -- LangGraph thread (also in agent_runs / approvals)
    class_id    INTEGER NOT NULL,
    instruction TEXT NOT NULL,
    mode        TEXT NOT NULL DEFAULT 'workers', -- workers (planner + editor) | solo (planner only) | offline (demo)
    status      TEXT NOT NULL DEFAULT 'running', -- running | waiting_for_approval | done | error
    output      TEXT,                            -- the planner's final message to the teacher
    error       TEXT,
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at  TEXT
);
CREATE INDEX IF NOT EXISTS idx_materials_runs_class ON materials_runs(class_id, created_at);

-- One row per drafted document revision (a draft version in library_files).
CREATE TABLE IF NOT EXISTS material_revisions (
    revision_id   INTEGER PRIMARY KEY AUTOINCREMENT,
    thread_id     TEXT,
    class_id      INTEGER NOT NULL,
    base_file_id  INTEGER NOT NULL,              -- the version the edits were made against
    draft_file_id INTEGER NOT NULL UNIQUE,       -- the new version (library_files.status = 'draft' until applied)
    instructions  TEXT NOT NULL,                 -- what the planner asked the editor to do
    date_changes  TEXT NOT NULL DEFAULT '[]',    -- JSON [{old, new}] from shift_dates
    edits_json    TEXT NOT NULL DEFAULT '[]',    -- JSON edits that were applied [{find, replace, reason}]
    failed_json   TEXT NOT NULL DEFAULT '[]',    -- JSON edits that could not be applied, with why
    warnings_json TEXT NOT NULL DEFAULT '[]',    -- JSON deterministic-check warnings
    summary       TEXT,                          -- one line for the teacher
    status        TEXT NOT NULL DEFAULT 'draft', -- draft | applied | rejected | superseded | reverted
    editor        TEXT,                          -- provider:model of the worker, 'planner' (solo) or 'offline'
    input_tokens  INTEGER,
    output_tokens INTEGER,
    latency_ms    INTEGER,
    docx_layout   TEXT,                          -- preserved (edited the teacher's .docx in place) | rebuilt
    created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    decided_at    TEXT
);
CREATE INDEX IF NOT EXISTS idx_material_revisions_thread ON material_revisions(thread_id);

-- Audit trail for assignment changes the teacher approved (before/after, so they can be undone by hand).
CREATE TABLE IF NOT EXISTS material_assignment_changes (
    change_id     INTEGER PRIMARY KEY AUTOINCREMENT,
    thread_id     TEXT,
    class_id      INTEGER NOT NULL,
    assignment_id INTEGER NOT NULL,
    before_json   TEXT NOT NULL,
    after_json    TEXT NOT NULL,
    applied_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_material_assignment_changes_thread ON material_assignment_changes(thread_id);

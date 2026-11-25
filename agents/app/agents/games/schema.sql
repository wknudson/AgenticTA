-- Owned by the study-games agent.
CREATE TABLE IF NOT EXISTS study_activities (
    activity_id  INTEGER PRIMARY KEY AUTOINCREMENT,
    class_id     INTEGER NOT NULL REFERENCES classes(class_id) ON DELETE CASCADE,
    assignment_id INTEGER REFERENCES assignments(assignment_id) ON DELETE SET NULL, -- the assessment it prepares for
    unit         TEXT,
    kind         TEXT NOT NULL,                 -- flashcards | matching | fill_in
    title        TEXT NOT NULL,
    items_json   TEXT NOT NULL,                 -- [{front, back, source_chunk_id}] etc.
    review_json  TEXT,                          -- reviewer verdicts per item
    attempts     INTEGER NOT NULL DEFAULT 1,    -- generate/review rounds it took
    status       TEXT NOT NULL DEFAULT 'draft', -- draft | published | rejected
    created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_study_activities_class ON study_activities(class_id, status);

-- Item-level outcomes let teachers see which concepts need another explanation.
-- Store only latest correctness/self-rating; do not store submitted answer text.
CREATE TABLE IF NOT EXISTS study_activity_responses (
    response_id   INTEGER PRIMARY KEY AUTOINCREMENT,
    activity_id   INTEGER NOT NULL REFERENCES study_activities(activity_id) ON DELETE CASCADE,
    student_id    INTEGER NOT NULL REFERENCES students(student_id) ON DELETE CASCADE,
    item_index    INTEGER NOT NULL,
    is_correct    INTEGER NOT NULL CHECK (is_correct IN (0, 1)), -- game result or flashcard self-rating
    answered_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    UNIQUE(activity_id, student_id, item_index)
);
CREATE INDEX IF NOT EXISTS idx_study_responses_activity_item ON study_activity_responses(activity_id, item_index);

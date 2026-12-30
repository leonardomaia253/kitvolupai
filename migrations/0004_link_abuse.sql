ALTER TABLE short_links ADD COLUMN disabled_at TEXT;
CREATE TABLE link_abuse_report (
 code TEXT PRIMARY KEY REFERENCES short_links(code), reports INTEGER NOT NULL DEFAULT 1,
 last_reported_at TEXT NOT NULL, reviewed_at TEXT
);

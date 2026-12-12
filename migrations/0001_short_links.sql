CREATE TABLE IF NOT EXISTS short_links (
  code TEXT PRIMARY KEY NOT NULL,
  url TEXT NOT NULL,
  clicks INTEGER NOT NULL DEFAULT 0 CHECK (clicks >= 0),
  owner TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS short_links_owner_created
  ON short_links (owner, created_at DESC);

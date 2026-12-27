CREATE TABLE availability_monitor (
  id TEXT PRIMARY KEY,
  state TEXT NOT NULL CHECK(state IN ('ok','down')),
  notified_state TEXT NOT NULL CHECK(notified_state IN ('ok','down')),
  last_sent_at TEXT,
  claim_token TEXT,
  lease_until TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE billing_provider_health (
  mode TEXT PRIMARY KEY CHECK (mode IN ('sandbox','production')),
  next_check_at TEXT NOT NULL,
  checked_at TEXT,
  result TEXT
);

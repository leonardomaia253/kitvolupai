CREATE TABLE billing_webhook_supplement (
  mode TEXT PRIMARY KEY CHECK(mode IN ('sandbox','production')),
  status TEXT NOT NULL CHECK(status IN ('sending','unknown','confirmed')),
  updated_at TEXT NOT NULL
);

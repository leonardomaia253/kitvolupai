CREATE TABLE billing_scheduler_health (
  id TEXT PRIMARY KEY CHECK(id='billing'),
  scheduled_at TEXT NOT NULL,
  completed_at TEXT NOT NULL,
  processed INTEGER NOT NULL,
  review_required INTEGER NOT NULL
);

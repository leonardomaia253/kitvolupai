CREATE TABLE web_vital_histogram (
  day TEXT NOT NULL,
  route TEXT NOT NULL,
  metric TEXT NOT NULL,
  bucket INTEGER NOT NULL,
  samples INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(day,route,metric,bucket)
);
CREATE TABLE budget_alert (
  service TEXT NOT NULL,
  month_utc TEXT NOT NULL,
  threshold INTEGER NOT NULL,
  observed INTEGER NOT NULL,
  budget INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  notified_at TEXT,
  last_attempt_at TEXT,
  PRIMARY KEY(service,month_utc,threshold)
);

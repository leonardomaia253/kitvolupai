CREATE TABLE IF NOT EXISTS platform_setting (
  id TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL CHECK (value IN ('sandbox', 'production')),
  updated_at TEXT NOT NULL,
  updated_by TEXT
);

INSERT OR IGNORE INTO platform_setting (id, value, updated_at, updated_by)
VALUES ('billing_mode', 'production', datetime('now'), 'migration');

DROP INDEX IF EXISTS abacate_subscription_one_open_per_org;
CREATE UNIQUE INDEX abacate_subscription_one_open_per_org_mode
  ON abacate_subscription(organization_id, dev_mode)
  WHERE status IN ('creating', 'pending', 'active', 'past_due');

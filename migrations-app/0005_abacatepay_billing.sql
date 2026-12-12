CREATE TABLE IF NOT EXISTS abacate_subscription (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  external_id TEXT NOT NULL UNIQUE,
  checkout_id TEXT UNIQUE,
  checkout_url TEXT,
  provider_subscription_id TEXT UNIQUE,
  provider_customer_id TEXT,
  plan TEXT NOT NULL DEFAULT 'pro',
  status TEXT NOT NULL CHECK (status IN ('creating','pending','active','past_due','cancelled','failed')),
  method TEXT,
  cycle TEXT,
  amount INTEGER,
  current_period_start TEXT,
  period_end TEXT,
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
  canceled_at TEXT,
  dev_mode INTEGER NOT NULL DEFAULT 0,
  provider_updated_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS abacate_subscription_one_open_per_org
  ON abacate_subscription(organization_id)
  WHERE status IN ('creating','pending','active','past_due');
CREATE INDEX IF NOT EXISTS abacate_subscription_org_recent
  ON abacate_subscription(organization_id, created_at DESC);

CREATE TABLE IF NOT EXISTS abacate_billing_event (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  received_at TEXT NOT NULL
);

CREATE TABLE transparent_billing_operation (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  dev_mode INTEGER NOT NULL CHECK(dev_mode IN (0,1)),
  cycle_start TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK(amount >= 100),
  reference TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK(status IN ('reserved','submitted','unknown','approved','rejected')),
  provider_charge_id TEXT,
  card_token_cipher TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(dev_mode,provider_charge_id)
);
CREATE UNIQUE INDEX transparent_billing_one_live_cycle ON transparent_billing_operation(organization_id,dev_mode,cycle_start)
  WHERE status IN ('reserved','submitted','unknown','approved');
CREATE INDEX transparent_billing_review ON transparent_billing_operation(status,updated_at);

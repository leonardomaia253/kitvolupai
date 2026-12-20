CREATE TABLE stripe_subscription (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  checkout_id TEXT UNIQUE,
  checkout_url TEXT,
  provider_subscription_id TEXT UNIQUE,
  status TEXT NOT NULL CHECK(status IN ('creating','pending','active','past_due','cancelled','failed')),
  plan TEXT NOT NULL DEFAULT 'pro',
  dev_mode INTEGER NOT NULL CHECK(dev_mode IN (0,1)),
  current_period_start TEXT,
  period_end TEXT,
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX stripe_one_open ON stripe_subscription(organization_id) WHERE status IN ('creating','pending','active','past_due');
CREATE TRIGGER stripe_prevent_cross_provider_insert BEFORE INSERT ON stripe_subscription
WHEN NEW.status IN ('creating','pending','active','past_due') AND EXISTS (
  SELECT 1 FROM abacate_subscription WHERE organization_id=NEW.organization_id AND status IN ('creating','pending','active','past_due')
) BEGIN SELECT RAISE(ABORT,'subscription_already_open'); END;
CREATE TRIGGER stripe_prevent_cross_provider_update BEFORE UPDATE OF status,organization_id ON stripe_subscription
WHEN NEW.status IN ('creating','pending','active','past_due') AND EXISTS (
  SELECT 1 FROM abacate_subscription WHERE organization_id=NEW.organization_id AND status IN ('creating','pending','active','past_due')
) BEGIN SELECT RAISE(ABORT,'subscription_already_open'); END;
CREATE TRIGGER abacate_prevent_cross_provider_insert BEFORE INSERT ON abacate_subscription
WHEN NEW.status IN ('creating','pending','active','past_due') AND EXISTS (
  SELECT 1 FROM stripe_subscription WHERE organization_id=NEW.organization_id AND status IN ('creating','pending','active','past_due')
) BEGIN SELECT RAISE(ABORT,'subscription_already_open'); END;
CREATE TRIGGER abacate_prevent_cross_provider_update BEFORE UPDATE OF status,organization_id ON abacate_subscription
WHEN NEW.status IN ('creating','pending','active','past_due') AND EXISTS (
  SELECT 1 FROM stripe_subscription WHERE organization_id=NEW.organization_id AND status IN ('creating','pending','active','past_due')
) BEGIN SELECT RAISE(ABORT,'subscription_already_open'); END;
CREATE VIEW billing_subscription AS
SELECT id,organization_id,plan,status,current_period_start,period_end,cancel_at_period_end,dev_mode,created_at,'abacatepay' AS provider FROM abacate_subscription
UNION ALL
SELECT id,organization_id,plan,status,current_period_start,period_end,cancel_at_period_end,dev_mode,created_at,'stripe' AS provider FROM stripe_subscription;
CREATE TABLE stripe_event (
  id TEXT PRIMARY KEY, received_at TEXT NOT NULL
);
CREATE TABLE financial_refund (
  provider TEXT NOT NULL CHECK(provider IN ('stripe','abacatepay')),
  dev_mode INTEGER NOT NULL CHECK(dev_mode IN (0,1)),
  payment_id TEXT NOT NULL,
  organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  operation_id TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK(status IN ('requested','pending','succeeded','failed','unknown')),
  provider_refund_id TEXT,
  reason TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(provider,dev_mode,payment_id)
);

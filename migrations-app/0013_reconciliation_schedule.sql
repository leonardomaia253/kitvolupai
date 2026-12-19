ALTER TABLE abacate_subscription ADD COLUMN last_reconciled_at TEXT;
ALTER TABLE stripe_subscription ADD COLUMN last_reconciled_at TEXT;
CREATE INDEX abacate_reconcile_schedule ON abacate_subscription(status,last_reconciled_at,created_at);
CREATE INDEX stripe_reconcile_schedule ON stripe_subscription(status,last_reconciled_at,created_at);

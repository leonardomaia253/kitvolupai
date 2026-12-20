ALTER TABLE usage_ledger ADD COLUMN dev_mode INTEGER NOT NULL DEFAULT 0 CHECK (dev_mode IN (0, 1));
CREATE INDEX IF NOT EXISTS usage_ledger_org_feature_mode_date_idx
  ON usage_ledger(organization_id, feature, dev_mode, created_at);

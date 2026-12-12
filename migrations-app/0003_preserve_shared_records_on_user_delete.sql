-- Shared workspace data belongs to the organization, not the user who first wrote it.
-- Keep the creator attribution while the account exists, then preserve the row with a
-- NULL creator when that user requests account deletion.
CREATE TABLE commercial_record_new (
  organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  collection TEXT NOT NULL,
  record_id TEXT NOT NULL,
  user_id TEXT REFERENCES user(id) ON DELETE SET NULL,
  payload TEXT NOT NULL CHECK (length(payload) <= 65536),
  updated_at TEXT NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
  PRIMARY KEY (organization_id, collection, record_id)
);
INSERT INTO commercial_record_new (organization_id, collection, record_id, user_id, payload, updated_at, deleted)
SELECT organization_id, collection, record_id, user_id, payload, updated_at, deleted FROM commercial_record;
DROP TABLE commercial_record;
ALTER TABLE commercial_record_new RENAME TO commercial_record;
CREATE INDEX commercial_record_org_collection_idx ON commercial_record(organization_id, collection, updated_at DESC);
CREATE TRIGGER IF NOT EXISTS commercial_record_active_limit_insert
BEFORE INSERT ON commercial_record
WHEN NEW.deleted = 0
  AND NOT EXISTS (
    SELECT 1 FROM commercial_record
    WHERE organization_id = NEW.organization_id
      AND collection = NEW.collection
      AND record_id = NEW.record_id
      AND deleted = 0
  )
  AND (
    SELECT COUNT(*) FROM commercial_record
    WHERE organization_id = NEW.organization_id
      AND collection = NEW.collection
      AND deleted = 0
  ) >= 1000
BEGIN
  SELECT RAISE(ABORT, 'MAX_ACTIVE_RECORDS_PER_COLLECTION');
END;
CREATE TRIGGER IF NOT EXISTS commercial_record_active_limit_update
BEFORE UPDATE OF deleted ON commercial_record
WHEN OLD.deleted = 1 AND NEW.deleted = 0
  AND (
    SELECT COUNT(*) FROM commercial_record
    WHERE organization_id = NEW.organization_id
      AND collection = NEW.collection
      AND deleted = 0
  ) >= 1000
BEGIN
  SELECT RAISE(ABORT, 'MAX_ACTIVE_RECORDS_PER_COLLECTION');
END;

CREATE TABLE usage_ledger_new (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES user(id) ON DELETE SET NULL,
  feature TEXT NOT NULL,
  units INTEGER NOT NULL CHECK (units > 0),
  idempotency_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(organization_id, idempotency_key)
);
INSERT INTO usage_ledger_new (id, organization_id, user_id, feature, units, idempotency_key, created_at)
SELECT id, organization_id, user_id, feature, units, idempotency_key, created_at FROM usage_ledger;
DROP TABLE usage_ledger;
ALTER TABLE usage_ledger_new RENAME TO usage_ledger;
CREATE INDEX usage_ledger_org_feature_date_idx ON usage_ledger(organization_id, feature, created_at);

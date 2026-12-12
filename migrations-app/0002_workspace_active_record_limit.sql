-- Keep server-side data within the per-collection limit enforced by the UI.
-- Tombstones are excluded so they can continue to propagate deletions across devices.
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

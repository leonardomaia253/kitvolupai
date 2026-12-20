-- Keep active-record cap checks and authentication rate-limit cleanup index-backed.
CREATE INDEX IF NOT EXISTS commercial_record_active_count_idx
  ON commercial_record (organization_id, collection)
  WHERE deleted = 0;

CREATE INDEX IF NOT EXISTS auth_rate_limit_last_request_idx
  ON auth_rate_limit (lastRequest);

-- FTS5 narrows material searches by organization and terms rather than scanning
-- every organization's full text with LIKE '%term%'.
CREATE VIRTUAL TABLE IF NOT EXISTS shared_material_fts USING fts5(
  organization_id,
  filename,
  search_text,
  content = 'shared_material',
  content_rowid = 'rowid',
  tokenize = "unicode61 remove_diacritics 2 tokenchars '_-'"
);

INSERT INTO shared_material_fts (rowid, organization_id, filename, search_text)
SELECT rowid, organization_id, filename, search_text FROM shared_material;

CREATE TRIGGER IF NOT EXISTS shared_material_fts_insert
AFTER INSERT ON shared_material BEGIN
  INSERT INTO shared_material_fts (rowid, organization_id, filename, search_text)
  VALUES (new.rowid, new.organization_id, new.filename, new.search_text);
END;

CREATE TRIGGER IF NOT EXISTS shared_material_fts_delete
AFTER DELETE ON shared_material BEGIN
  INSERT INTO shared_material_fts (shared_material_fts, rowid, organization_id, filename, search_text)
  VALUES ('delete', old.rowid, old.organization_id, old.filename, old.search_text);
END;

CREATE TRIGGER IF NOT EXISTS shared_material_fts_update
AFTER UPDATE OF organization_id, filename, search_text ON shared_material BEGIN
  INSERT INTO shared_material_fts (shared_material_fts, rowid, organization_id, filename, search_text)
  VALUES ('delete', old.rowid, old.organization_id, old.filename, old.search_text);
  INSERT INTO shared_material_fts (rowid, organization_id, filename, search_text)
  VALUES (new.rowid, new.organization_id, new.filename, new.search_text);
END;

-- Limit index/storage growth per organization. 100 files x 200k indexed characters
-- bounds each organization's FTS corpus while allowing small teams useful headroom.
CREATE TRIGGER IF NOT EXISTS shared_material_org_limit
BEFORE INSERT ON shared_material
WHEN (SELECT COUNT(*) FROM shared_material WHERE organization_id = new.organization_id) >= 100
BEGIN
  SELECT RAISE(ABORT, 'MAX_SHARED_MATERIALS_PER_ORGANIZATION');
END;

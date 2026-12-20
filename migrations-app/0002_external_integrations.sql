CREATE TABLE IF NOT EXISTS external_integration (
  organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('hubspot','pipedrive','google','microsoft')),
  credentials TEXT NOT NULL,
  metadata TEXT NOT NULL DEFAULT '{}',
  connected_by TEXT NOT NULL,
  connected_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (organization_id, provider)
);

CREATE INDEX IF NOT EXISTS external_integration_org
ON external_integration (organization_id, provider);

CREATE TABLE IF NOT EXISTS shared_material (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  content_type TEXT NOT NULL,
  search_text TEXT NOT NULL,
  uploaded_by TEXT NOT NULL,
  uploaded_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS shared_material_org_uploaded
ON shared_material (organization_id, uploaded_at DESC);

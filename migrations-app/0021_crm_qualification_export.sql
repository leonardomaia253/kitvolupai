CREATE TABLE crm_qualification_export (
  organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK(provider IN ('hubspot','pipedrive')),
  connection_at TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('sending','unknown','failed','succeeded')),
  note_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (organization_id, provider, connection_at, payload_hash)
);

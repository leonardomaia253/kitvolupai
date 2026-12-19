CREATE TABLE calendar_operation (
  organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK(provider IN ('google','microsoft')),
  operation_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  connection_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('creating','unknown','succeeded')),
  lease_id TEXT,
  lease_until INTEGER,
  event_id TEXT,
  event_url TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(organization_id,provider,operation_id)
);

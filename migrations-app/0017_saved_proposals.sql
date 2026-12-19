CREATE TABLE saved_proposal (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  created_by TEXT REFERENCES user(id) ON DELETE SET NULL,
  request_key TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  content_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (organization_id, request_key)
);
CREATE INDEX saved_proposal_org_created_idx ON saved_proposal(organization_id, created_at DESC, id DESC);

CREATE TABLE pricing_approval (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  request_key TEXT NOT NULL,
  requester_id TEXT NOT NULL,
  context TEXT NOT NULL,
  reference_cents INTEGER NOT NULL,
  discount_bps INTEGER NOT NULL,
  limit_bps INTEGER NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected')),
  created_at TEXT NOT NULL,
  reviewer_id TEXT,
  decision_reason TEXT,
  decided_at TEXT,
  UNIQUE(organization_id, request_key)
);
CREATE INDEX pricing_approval_org_created ON pricing_approval(organization_id, created_at DESC);

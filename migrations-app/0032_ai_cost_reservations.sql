CREATE TABLE ai_cost_reservation (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  dev_mode INTEGER NOT NULL CHECK(dev_mode IN (0,1)),
  month_utc TEXT NOT NULL,
  estimated_micro_brl INTEGER NOT NULL CHECK(estimated_micro_brl > 0),
  created_at TEXT NOT NULL
);
CREATE INDEX ai_cost_month_idx ON ai_cost_reservation(dev_mode,month_utc);
CREATE INDEX ai_cost_org_idx ON ai_cost_reservation(organization_id,dev_mode,created_at);
CREATE TABLE guest_document_usage (
  subject TEXT NOT NULL,
  month_utc TEXT NOT NULL,
  request_key TEXT NOT NULL,
  units INTEGER NOT NULL CHECK(units > 0),
  created_at TEXT NOT NULL,
  PRIMARY KEY(subject,month_utc,request_key)
);
CREATE TABLE service_monthly_usage (
  service TEXT NOT NULL,
  month_utc TEXT NOT NULL,
  requests INTEGER NOT NULL CHECK(requests > 0),
  PRIMARY KEY(service,month_utc)
);

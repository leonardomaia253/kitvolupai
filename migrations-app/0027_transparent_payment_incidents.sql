CREATE TABLE transparent_payment_incident (
  operation_id TEXT PRIMARY KEY REFERENCES transparent_billing_operation(id),
  organization_id TEXT NOT NULL,
  dev_mode INTEGER NOT NULL CHECK(dev_mode IN (0,1)),
  provider_charge_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('disputed','resolved','refunded')),
  provider_updated_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(dev_mode,provider_charge_id)
);
CREATE INDEX transparent_incident_open ON transparent_payment_incident(organization_id,dev_mode,status);

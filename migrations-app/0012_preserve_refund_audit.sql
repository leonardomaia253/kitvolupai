-- Financial audit records must survive workspace deletion.
ALTER TABLE financial_refund RENAME TO financial_refund_previous;
CREATE TABLE financial_refund (
  provider TEXT NOT NULL CHECK(provider IN ('stripe','abacatepay')),
  dev_mode INTEGER NOT NULL CHECK(dev_mode IN (0,1)),
  payment_id TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  operation_id TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK(status IN ('requested','pending','succeeded','failed','unknown')),
  provider_refund_id TEXT,
  reason TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(provider,dev_mode,payment_id)
);
INSERT INTO financial_refund SELECT * FROM financial_refund_previous;
DROP TABLE financial_refund_previous;

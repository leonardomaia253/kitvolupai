ALTER TABLE abacate_subscription ADD COLUMN billing_kind TEXT NOT NULL DEFAULT 'hosted' CHECK(billing_kind IN ('hosted','transparent'));
CREATE TABLE transparent_subscription_profile (
  subscription_id TEXT PRIMARY KEY REFERENCES abacate_subscription(id) ON DELETE CASCADE,
  customer_cipher TEXT NOT NULL,
  consent_user_id TEXT NOT NULL,
  consent_at TEXT NOT NULL,
  consent_amount INTEGER NOT NULL CHECK(consent_amount>=100),
  initial_cycle_start TEXT NOT NULL,
  initial_operation_id TEXT,
  updated_at TEXT NOT NULL
);

ALTER TABLE abacate_subscription
  ADD COLUMN checkout_state TEXT NOT NULL DEFAULT 'ready'
  CHECK (checkout_state IN ('in_flight','ready','unknown','duplicate','failed'));

ALTER TABLE abacate_subscription ADD COLUMN cancel_requested_at TEXT;

UPDATE abacate_subscription
SET checkout_state='unknown'
WHERE status='creating' AND checkout_id IS NULL;

CREATE INDEX IF NOT EXISTS abacate_subscription_recovery_idx
  ON abacate_subscription(status, checkout_state, updated_at);

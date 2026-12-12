CREATE TABLE IF NOT EXISTS durable_rate_limits (
  key TEXT PRIMARY KEY NOT NULL,
  window_start INTEGER NOT NULL,
  hits INTEGER NOT NULL CHECK (hits >= 0)
);

CREATE INDEX IF NOT EXISTS durable_rate_limits_window_idx
  ON durable_rate_limits (window_start);

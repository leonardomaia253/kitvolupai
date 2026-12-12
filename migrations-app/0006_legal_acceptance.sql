CREATE TABLE IF NOT EXISTS legal_acceptance (
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  terms_version TEXT NOT NULL,
  privacy_version TEXT NOT NULL,
  accepted_at TEXT NOT NULL,
  PRIMARY KEY (user_id, terms_version, privacy_version)
);

CREATE INDEX IF NOT EXISTS legal_acceptance_user_recent_idx
  ON legal_acceptance(user_id, accepted_at DESC);

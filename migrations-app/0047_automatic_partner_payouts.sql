ALTER TABLE partner ADD COLUMN automatic_payout_consent_at TEXT;
ALTER TABLE partner ADD COLUMN automatic_payout_blocked_at TEXT;
CREATE TABLE partner_automation_audit (
 id INTEGER PRIMARY KEY AUTOINCREMENT, partner_id TEXT NOT NULL REFERENCES partner(id),
 event TEXT NOT NULL, created_at TEXT NOT NULL
);

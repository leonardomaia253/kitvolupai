ALTER TABLE partner ADD COLUMN beneficiary_verified_by TEXT;
ALTER TABLE partner ADD COLUMN beneficiary_verified_at TEXT;
ALTER TABLE partner ADD COLUMN beneficiary_evidence TEXT;
DROP TRIGGER partner_earn;
CREATE TRIGGER partner_earn AFTER INSERT ON billing_transition
WHEN NEW.dev_mode=0 AND NEW.kind='charge' AND NEW.amount_delta_brl_cents>0
BEGIN
 INSERT OR IGNORE INTO partner_entry(operation_id,kind,partner_id,cents,available_at,created_at)
 SELECT NEW.operation_id,'earn',a.partner_id,CAST(NEW.amount_delta_brl_cents*a.rate_bps/10000 AS INTEGER),
 strftime('%Y-%m-%dT%H:%M:%fZ',NEW.recorded_at,'+5 days'),NEW.recorded_at
 FROM partner_attribution a JOIN partner p ON p.id=a.partner_id
 WHERE a.organization_id=NEW.organization_id AND a.created_at<=NEW.recorded_at
 AND p.beneficiary_verified_at IS NOT NULL
 AND NOT EXISTS(SELECT 1 FROM member m JOIN user u ON u.id=m.userId
   WHERE m.organizationId=a.organization_id AND lower(u.email)=lower(p.email));
END;
CREATE TABLE partner_payout_approval (
 payout_id TEXT PRIMARY KEY REFERENCES partner_payout(id),
 requested_by TEXT NOT NULL, approved_by TEXT, approved_at TEXT,
 CHECK(approved_by IS NULL OR approved_by!=requested_by)
);
CREATE INDEX partner_payout_approval_pending ON partner_payout_approval(approved_at);
CREATE TABLE finance_cost_reconciliation (
 month TEXT NOT NULL, category TEXT NOT NULL CHECK(category IN ('ai','payment','tax','other')),
 cents INTEGER NOT NULL CHECK(cents>=0), evidence TEXT NOT NULL, recorded_by TEXT NOT NULL,
 recorded_at TEXT NOT NULL, PRIMARY KEY(month,category)
);
CREATE TABLE finance_cost_audit (
 id INTEGER PRIMARY KEY AUTOINCREMENT, month TEXT NOT NULL, category TEXT NOT NULL,
 cents INTEGER NOT NULL, evidence TEXT NOT NULL, recorded_by TEXT NOT NULL, recorded_at TEXT NOT NULL
);
CREATE TABLE finance_alert (
 id TEXT PRIMARY KEY, created_at TEXT NOT NULL, attempted_at TEXT, sent_at TEXT
);
CREATE TABLE partner_email_review (
 id INTEGER PRIMARY KEY AUTOINCREMENT,event_id TEXT NOT NULL,decision TEXT NOT NULL,
 reviewed_by TEXT NOT NULL,reviewed_at TEXT NOT NULL
);
CREATE TRIGGER finance_cost_insert AFTER INSERT ON finance_cost_reconciliation BEGIN
 INSERT INTO finance_cost_audit(month,category,cents,evidence,recorded_by,recorded_at)
 VALUES(NEW.month,NEW.category,NEW.cents,NEW.evidence,NEW.recorded_by,NEW.recorded_at);
END;
CREATE TRIGGER finance_cost_update AFTER UPDATE ON finance_cost_reconciliation BEGIN
 INSERT INTO finance_cost_audit(month,category,cents,evidence,recorded_by,recorded_at)
 VALUES(NEW.month,NEW.category,NEW.cents,NEW.evidence,NEW.recorded_by,NEW.recorded_at);
END;
ALTER TABLE partner_email_outbox ADD COLUMN cancelled_at TEXT;
ALTER TABLE partner_email_outbox ADD COLUMN delivery_state TEXT NOT NULL DEFAULT 'pending'
 CHECK(delivery_state IN ('pending','sending','unknown','sent'));
UPDATE partner_email_outbox SET delivery_state='sent' WHERE sent_at IS NOT NULL;
CREATE TRIGGER partner_email_contact_change AFTER UPDATE OF email ON partner
WHEN OLD.email IS NOT NEW.email AND OLD.email IS NOT NULL
BEGIN
 UPDATE partner_email_outbox SET cancelled_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
 WHERE recipient=OLD.email AND sent_at IS NULL AND cancelled_at IS NULL;
END;

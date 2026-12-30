ALTER TABLE partner ADD COLUMN email TEXT;
CREATE TABLE partner_email_outbox (
 event_id TEXT PRIMARY KEY, recipient TEXT NOT NULL, kind TEXT NOT NULL,
 cents INTEGER, available_at TEXT, created_at TEXT NOT NULL,
 attempted_at TEXT, sent_at TEXT
);
CREATE INDEX partner_email_pending ON partner_email_outbox(sent_at,attempted_at,created_at);
CREATE TRIGGER partner_email_welcome AFTER INSERT ON partner WHEN NEW.email IS NOT NULL
BEGIN
 INSERT OR IGNORE INTO partner_email_outbox(event_id,recipient,kind,created_at)
 VALUES('welcome:'||NEW.id,NEW.email,'welcome',NEW.created_at);
END;
CREATE TRIGGER partner_email_attribution AFTER INSERT ON partner_attribution
BEGIN
 INSERT OR IGNORE INTO partner_email_outbox(event_id,recipient,kind,created_at)
 SELECT 'attribution:'||NEW.organization_id,email,'attribution',NEW.created_at FROM partner
 WHERE id=NEW.partner_id AND email IS NOT NULL;
END;
CREATE TRIGGER partner_email_entry AFTER INSERT ON partner_entry
BEGIN
 INSERT OR IGNORE INTO partner_email_outbox(event_id,recipient,kind,cents,available_at,created_at)
 SELECT NEW.kind||':'||NEW.operation_id,email,NEW.kind,NEW.cents,NEW.available_at,NEW.created_at
 FROM partner WHERE id=NEW.partner_id AND email IS NOT NULL AND NEW.cents!=0;
END;
CREATE TRIGGER partner_email_payout_start AFTER INSERT ON partner_payout
BEGIN
 INSERT OR IGNORE INTO partner_email_outbox(event_id,recipient,kind,cents,created_at)
 SELECT 'payout:'||NEW.id||':reserved',email,'payout_reserved',NEW.cents,NEW.created_at
 FROM partner WHERE id=NEW.partner_id AND email IS NOT NULL;
END;
CREATE TRIGGER partner_email_payout_change AFTER UPDATE OF status ON partner_payout
WHEN OLD.status!=NEW.status AND NEW.status IN ('unknown','complete','failed')
BEGIN
 INSERT OR IGNORE INTO partner_email_outbox(event_id,recipient,kind,cents,created_at)
 SELECT 'payout:'||NEW.id||':'||NEW.status,email,'payout_'||NEW.status,NEW.cents,NEW.updated_at
 FROM partner WHERE id=NEW.partner_id AND email IS NOT NULL;
END;

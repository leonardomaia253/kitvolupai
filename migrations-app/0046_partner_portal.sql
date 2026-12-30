ALTER TABLE partner ADD COLUMN user_id TEXT REFERENCES user(id);
ALTER TABLE partner ADD COLUMN referral_code TEXT;
ALTER TABLE partner ADD COLUMN terms_accepted_at TEXT;
ALTER TABLE partner ADD COLUMN terms_version TEXT;
CREATE UNIQUE INDEX partner_user_unique ON partner(user_id) WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX partner_code_unique ON partner(referral_code) WHERE referral_code IS NOT NULL;
CREATE TABLE partner_application (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL UNIQUE REFERENCES user(id),
 name TEXT NOT NULL, channel TEXT NOT NULL, pix_type TEXT NOT NULL,
 pix_cipher TEXT NOT NULL, pix_hash TEXT NOT NULL UNIQUE, email TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected')),
 consent_at TEXT NOT NULL, reviewed_at TEXT, reviewed_by TEXT, review_reason TEXT
);
CREATE TABLE partner_visit_daily (
 partner_id TEXT NOT NULL REFERENCES partner(id), day TEXT NOT NULL, visits INTEGER NOT NULL,
 PRIMARY KEY(partner_id,day)
);
CREATE TABLE partner_beneficiary_access (
 id INTEGER PRIMARY KEY AUTOINCREMENT, partner_id TEXT NOT NULL REFERENCES partner(id),
 actor TEXT NOT NULL, accessed_at TEXT NOT NULL
);
DROP TRIGGER partner_earn;
CREATE TRIGGER partner_earn AFTER INSERT ON billing_transition
WHEN NEW.dev_mode=0 AND NEW.kind='charge' AND NEW.amount_delta_brl_cents>0
BEGIN
 INSERT OR IGNORE INTO partner_entry(operation_id,kind,partner_id,cents,available_at,created_at)
 SELECT NEW.operation_id,'earn',a.partner_id,CAST(NEW.amount_delta_brl_cents*a.rate_bps/10000 AS INTEGER),
 strftime('%Y-%m-%dT%H:%M:%fZ',NEW.recorded_at,'+5 days'),NEW.recorded_at
 FROM partner_attribution a JOIN partner p ON p.id=a.partner_id
 WHERE a.organization_id=NEW.organization_id AND a.created_at<=NEW.recorded_at
 AND p.beneficiary_verified_at IS NOT NULL AND p.terms_version='partners-v1'
 AND NOT EXISTS(SELECT 1 FROM member m JOIN user u ON u.id=m.userId
   WHERE m.organizationId=a.organization_id AND lower(u.email)=lower(p.email));
END;
CREATE TRIGGER partner_application_received AFTER INSERT ON partner_application BEGIN
 INSERT OR IGNORE INTO partner_email_outbox(event_id,recipient,kind,created_at)
 VALUES('application:'||NEW.id||':received',NEW.email,'application_received',NEW.consent_at);
END;
CREATE TRIGGER partner_application_rejected AFTER UPDATE OF status ON partner_application
WHEN NEW.status='rejected' AND OLD.status!=NEW.status BEGIN
 INSERT OR IGNORE INTO partner_email_outbox(event_id,recipient,kind,created_at)
 VALUES('application:'||NEW.id||':rejected',NEW.email,'application_rejected',NEW.reviewed_at);
END;
CREATE TRIGGER partner_application_resubmitted AFTER UPDATE OF status ON partner_application
WHEN OLD.status='rejected' AND NEW.status='pending' BEGIN
 INSERT OR IGNORE INTO partner_email_outbox(event_id,recipient,kind,created_at)
 VALUES('application:'||NEW.id||':received:'||NEW.consent_at,NEW.email,'application_received',NEW.consent_at);
END;
CREATE TRIGGER partner_beneficiary_verified AFTER UPDATE OF beneficiary_verified_at ON partner
WHEN OLD.beneficiary_verified_at IS NULL AND NEW.beneficiary_verified_at IS NOT NULL AND NEW.email IS NOT NULL
BEGIN
 INSERT OR IGNORE INTO partner_email_outbox(event_id,recipient,kind,created_at)
 VALUES('beneficiary:'||NEW.id||':'||NEW.beneficiary_verified_at,NEW.email,'beneficiary_verified',NEW.beneficiary_verified_at);
END;

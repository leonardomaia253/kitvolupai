ALTER TABLE pricing_approval ADD COLUMN consumed_at TEXT;
ALTER TABLE pricing_approval ADD COLUMN consumed_reference TEXT;
CREATE TABLE admin_stepup_attempt (
 user_id TEXT PRIMARY KEY, window_start INTEGER NOT NULL, attempts INTEGER NOT NULL,
 last_counter INTEGER NOT NULL DEFAULT -1
);
CREATE TABLE admin_mfa (
 user_id TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
 secret_cipher TEXT NOT NULL, confirmed_at TEXT, created_at TEXT NOT NULL
);
CREATE TABLE partner_risk_review (
 partner_id TEXT PRIMARY KEY REFERENCES partner(id), reason TEXT NOT NULL, created_at TEXT NOT NULL,
 resolved_at TEXT, resolved_by TEXT, evidence TEXT
);
CREATE TABLE ai_usage_measurement (
 reservation_id TEXT PRIMARY KEY REFERENCES ai_cost_reservation(id), prompt_tokens INTEGER NOT NULL,
 completion_tokens INTEGER NOT NULL, estimated_micro_brl INTEGER, recorded_at TEXT NOT NULL
);
CREATE TABLE partner_payout_discrepancy (
 payout_id TEXT PRIMARY KEY REFERENCES partner_payout(id), provider_id TEXT NOT NULL,
 observed_amount INTEGER NOT NULL, observed_fee INTEGER NOT NULL, observed_status TEXT NOT NULL, recorded_at TEXT NOT NULL
);
CREATE TRIGGER ai_cost_reservation_increase AFTER UPDATE OF estimated_micro_brl ON ai_cost_reservation
WHEN NEW.estimated_micro_brl>OLD.estimated_micro_brl
BEGIN
 UPDATE ai_cost_monthly SET estimated_micro_brl=estimated_micro_brl+NEW.estimated_micro_brl-OLD.estimated_micro_brl
 WHERE dev_mode=NEW.dev_mode AND month_utc=NEW.month_utc;
END;
CREATE TRIGGER partner_referral_risk AFTER INSERT ON partner_attribution
WHEN EXISTS(SELECT 1 FROM member m JOIN member m2 ON m2.userId=m.userId AND m2.role='owner'
 JOIN partner_attribution a ON a.organization_id=m2.organizationId AND a.partner_id=NEW.partner_id
 WHERE m.organizationId=NEW.organization_id AND m.role='owner'
 GROUP BY m.userId HAVING COUNT(DISTINCT a.organization_id)>=3)
BEGIN
 INSERT INTO partner_risk_review(partner_id,reason,created_at)
 VALUES(NEW.partner_id,'multiple_organizations_same_owner',NEW.created_at)
 ON CONFLICT(partner_id) DO UPDATE SET reason=excluded.reason,created_at=excluded.created_at,resolved_at=NULL,resolved_by=NULL,evidence=NULL;
END;
-- Revoke stale partner bindings and consent left by earlier contact changes.
UPDATE partner SET user_id=NULL,automatic_payout_consent_at=NULL,terms_version=NULL,terms_accepted_at=NULL,
 beneficiary_verified_at=NULL,beneficiary_verified_by=NULL,beneficiary_evidence=NULL,referral_code=NULL
 WHERE user_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM user u WHERE u.id=partner.user_id AND lower(u.email)=lower(partner.email) AND u.emailVerified=1);
UPDATE partner_payout SET status='failed',updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
 WHERE status='reserved' AND partner_id IN (SELECT id FROM partner WHERE beneficiary_verified_at IS NULL);

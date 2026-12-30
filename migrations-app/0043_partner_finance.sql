CREATE TABLE partner (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, rate_bps INTEGER NOT NULL CHECK(rate_bps BETWEEN 0 AND 10000),
 pix_type TEXT NOT NULL CHECK(pix_type IN ('CPF','CNPJ','EMAIL','PHONE','RANDOM')),
 pix_cipher TEXT NOT NULL, pix_hash TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL
);
CREATE TABLE partner_attribution (
 organization_id TEXT PRIMARY KEY REFERENCES organization(id), partner_id TEXT NOT NULL REFERENCES partner(id),
 rate_bps INTEGER NOT NULL CHECK(rate_bps BETWEEN 0 AND 10000), created_at TEXT NOT NULL
);
CREATE TABLE partner_entry (
 operation_id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('earn','reverse')),
 partner_id TEXT NOT NULL REFERENCES partner(id), cents INTEGER NOT NULL,
 available_at TEXT NOT NULL, created_at TEXT NOT NULL,
 PRIMARY KEY(operation_id,kind)
);
CREATE INDEX partner_entry_balance ON partner_entry(partner_id,available_at);
CREATE TABLE partner_payout (
 id TEXT PRIMARY KEY, partner_id TEXT NOT NULL REFERENCES partner(id),
 day TEXT NOT NULL UNIQUE, cents INTEGER NOT NULL CHECK(cents>=10000),
 fee INTEGER NOT NULL CHECK(fee=80), status TEXT NOT NULL CHECK(status IN ('reserved','submitted','unknown','complete','failed')),
 provider_id TEXT UNIQUE, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
-- Only verified production charges attributed before payment earn commission.
CREATE TRIGGER partner_earn AFTER INSERT ON billing_transition
WHEN NEW.dev_mode=0 AND NEW.kind='charge' AND NEW.amount_delta_brl_cents>0
BEGIN
 INSERT OR IGNORE INTO partner_entry(operation_id,kind,partner_id,cents,available_at,created_at)
 SELECT NEW.operation_id,'earn',a.partner_id,CAST(NEW.amount_delta_brl_cents*a.rate_bps/10000 AS INTEGER),
 strftime('%Y-%m-%dT%H:%M:%fZ',NEW.recorded_at,'+5 days'),NEW.recorded_at
 FROM partner_attribution a WHERE a.organization_id=NEW.organization_id AND a.created_at<=NEW.recorded_at;
END;
CREATE TRIGGER partner_reverse AFTER INSERT ON billing_transition
WHEN NEW.dev_mode=0 AND NEW.kind='incident' AND NEW.status='refunded'
BEGIN
 INSERT OR IGNORE INTO partner_entry(operation_id,kind,partner_id,cents,available_at,created_at)
 SELECT operation_id,'reverse',partner_id,-cents,NEW.recorded_at,NEW.recorded_at
 FROM partner_entry WHERE operation_id=NEW.operation_id AND kind='earn';
END;

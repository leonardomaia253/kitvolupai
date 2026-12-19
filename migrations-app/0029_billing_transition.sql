-- One row per transition. Refund requests carry no monetary impact.
CREATE TABLE billing_transition (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  organization_id TEXT NOT NULL, dev_mode INTEGER NOT NULL,
  kind TEXT NOT NULL, operation_id TEXT NOT NULL, charge_id TEXT,
  previous_status TEXT, status TEXT NOT NULL, amount_delta_brl_cents INTEGER NOT NULL,
  recorded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX billing_transition_org ON billing_transition(organization_id,dev_mode,seq);
CREATE TRIGGER journal_charge_start AFTER INSERT ON transparent_billing_operation

BEGIN
  INSERT INTO billing_transition(organization_id,dev_mode,kind,operation_id,charge_id,previous_status,status,amount_delta_brl_cents)
  VALUES(NEW.organization_id,NEW.dev_mode,'charge',NEW.id,NEW.provider_charge_id,NULL,NEW.status,CASE WHEN NEW.status='approved' AND NOT EXISTS (SELECT 1 FROM transparent_payment_incident WHERE operation_id=NEW.id AND status='refunded') THEN NEW.amount ELSE 0 END);
END;
CREATE TRIGGER journal_charge_change AFTER UPDATE OF status ON transparent_billing_operation
WHEN OLD.status<>NEW.status
BEGIN
  INSERT INTO billing_transition(organization_id,dev_mode,kind,operation_id,charge_id,previous_status,status,amount_delta_brl_cents)
  VALUES(NEW.organization_id,NEW.dev_mode,'charge',NEW.id,NEW.provider_charge_id,OLD.status,NEW.status,CASE WHEN NEW.status='approved' AND NOT EXISTS (SELECT 1 FROM transparent_payment_incident WHERE operation_id=NEW.id AND status='refunded') THEN NEW.amount ELSE 0 END);
END;
CREATE TRIGGER journal_incident_start AFTER INSERT ON transparent_payment_incident

BEGIN
  INSERT INTO billing_transition(organization_id,dev_mode,kind,operation_id,charge_id,previous_status,status,amount_delta_brl_cents)
  VALUES(NEW.organization_id,NEW.dev_mode,'incident',NEW.operation_id,NEW.provider_charge_id,NULL,NEW.status,CASE WHEN NEW.status='refunded' THEN -COALESCE((SELECT amount FROM transparent_billing_operation WHERE id=NEW.operation_id AND status='approved'),0) ELSE 0 END);
END;
CREATE TRIGGER journal_incident_change AFTER UPDATE OF status ON transparent_payment_incident
WHEN OLD.status<>NEW.status
BEGIN
  INSERT INTO billing_transition(organization_id,dev_mode,kind,operation_id,charge_id,previous_status,status,amount_delta_brl_cents)
  VALUES(NEW.organization_id,NEW.dev_mode,'incident',NEW.operation_id,NEW.provider_charge_id,OLD.status,NEW.status,CASE WHEN NEW.status='refunded' THEN -COALESCE((SELECT amount FROM transparent_billing_operation WHERE id=NEW.operation_id AND status='approved'),0) ELSE 0 END);
END;
CREATE TRIGGER journal_refund_request_start AFTER INSERT ON financial_refund
WHEN NEW.provider='abacatepay'
BEGIN
  INSERT INTO billing_transition(organization_id,dev_mode,kind,operation_id,charge_id,previous_status,status,amount_delta_brl_cents)
  VALUES(NEW.organization_id,NEW.dev_mode,'refund_request',NEW.operation_id,NEW.payment_id,NULL,NEW.status,0);
END;
CREATE TRIGGER journal_refund_request_change AFTER UPDATE OF status ON financial_refund
WHEN OLD.status<>NEW.status AND NEW.provider='abacatepay'
BEGIN
  INSERT INTO billing_transition(organization_id,dev_mode,kind,operation_id,charge_id,previous_status,status,amount_delta_brl_cents)
  VALUES(NEW.organization_id,NEW.dev_mode,'refund_request',NEW.operation_id,NEW.payment_id,OLD.status,NEW.status,0);
END;

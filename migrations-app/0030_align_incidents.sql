DROP TRIGGER IF EXISTS journal_incident_start;
DROP TRIGGER IF EXISTS journal_incident_change;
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

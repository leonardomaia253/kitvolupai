CREATE INDEX usage_ledger_org_mode_date_feature_idx
  ON usage_ledger(organization_id,dev_mode,created_at,feature);
CREATE INDEX guest_document_usage_month_idx ON guest_document_usage(month_utc);
CREATE TABLE ai_cost_monthly (
  dev_mode INTEGER NOT NULL,
  month_utc TEXT NOT NULL,
  estimated_micro_brl INTEGER NOT NULL CHECK(estimated_micro_brl >= 0),
  PRIMARY KEY(dev_mode,month_utc)
);
INSERT INTO ai_cost_monthly(dev_mode,month_utc,estimated_micro_brl)
  SELECT dev_mode,month_utc,SUM(estimated_micro_brl)
  FROM ai_cost_reservation GROUP BY dev_mode,month_utc;
CREATE TRIGGER ai_cost_reservation_monthly_insert AFTER INSERT ON ai_cost_reservation
BEGIN
  INSERT INTO ai_cost_monthly(dev_mode,month_utc,estimated_micro_brl)
    VALUES(NEW.dev_mode,NEW.month_utc,NEW.estimated_micro_brl)
    ON CONFLICT(dev_mode,month_utc) DO UPDATE SET
      estimated_micro_brl=estimated_micro_brl+excluded.estimated_micro_brl;
END;

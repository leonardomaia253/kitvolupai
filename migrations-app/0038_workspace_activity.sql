CREATE TABLE workspace_activity_month (
  organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  month_utc TEXT NOT NULL,
  PRIMARY KEY(organization_id,month_utc)
);
CREATE INDEX workspace_activity_month_idx ON workspace_activity_month(month_utc,organization_id);
INSERT OR IGNORE INTO workspace_activity_month(organization_id,month_utc)
  SELECT organization_id,substr(created_at,1,7) FROM usage_ledger WHERE dev_mode=0 GROUP BY organization_id,substr(created_at,1,7);
CREATE TRIGGER workspace_activity_record AFTER INSERT ON usage_ledger WHEN NEW.dev_mode=0 BEGIN
  INSERT OR IGNORE INTO workspace_activity_month(organization_id,month_utc)
    VALUES (NEW.organization_id,substr(NEW.created_at,1,7));
END;

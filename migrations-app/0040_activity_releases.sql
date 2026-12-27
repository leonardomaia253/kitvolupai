CREATE TRIGGER workspace_activity_release AFTER DELETE ON usage_ledger WHEN OLD.dev_mode=0 BEGIN
  DELETE FROM workspace_activity_month WHERE organization_id=OLD.organization_id AND month_utc=substr(OLD.created_at,1,7)
    AND NOT EXISTS (SELECT 1 FROM usage_ledger WHERE organization_id=OLD.organization_id AND dev_mode=0
      AND created_at>=substr(OLD.created_at,1,7)||'-01'
      AND created_at<strftime('%Y-%m',date(substr(OLD.created_at,1,7)||'-01','+1 month'))||'-01');
END;

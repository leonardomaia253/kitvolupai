CREATE TABLE funnel_event_dedupe (event_id TEXT PRIMARY KEY, created_at TEXT NOT NULL, event TEXT NOT NULL, tool TEXT NOT NULL);
CREATE INDEX funnel_event_expiry ON funnel_event_dedupe(created_at);
CREATE TABLE funnel_daily (
  day TEXT NOT NULL, event TEXT NOT NULL, tool TEXT NOT NULL, total INTEGER NOT NULL,
  PRIMARY KEY(day,event,tool)
);
CREATE TRIGGER funnel_increment AFTER INSERT ON funnel_event_dedupe BEGIN
  INSERT INTO funnel_daily(day,event,tool,total) VALUES (substr(NEW.created_at,1,10),NEW.event,NEW.tool,1)
  ON CONFLICT(day,event,tool) DO UPDATE SET total=total+1;
END;

CREATE TABLE support_notification (
  event_id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES support_ticket(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  attempted_at TEXT,
  sent_at TEXT
);
CREATE INDEX support_notification_pending ON support_notification(sent_at,attempted_at,created_at);
CREATE TRIGGER support_ticket_notify AFTER INSERT ON support_ticket BEGIN
  INSERT INTO support_notification(event_id,ticket_id,created_at) VALUES(NEW.id,NEW.id,NEW.created_at);
END;
CREATE TRIGGER support_reply_notify AFTER INSERT ON support_message WHEN NEW.author_role='customer' BEGIN
  INSERT INTO support_notification(event_id,ticket_id,created_at) VALUES(NEW.id,NEW.ticket_id,NEW.created_at);
END;

CREATE TABLE support_message (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES support_ticket(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  author_role TEXT NOT NULL CHECK(author_role IN ('customer','admin')),
  request_key TEXT NOT NULL,
  message TEXT NOT NULL CHECK(length(message) BETWEEN 10 AND 4000),
  created_at TEXT NOT NULL,
  UNIQUE(ticket_id,author_id,request_key)
);
CREATE INDEX support_message_ticket_created ON support_message(ticket_id,created_at,id);
CREATE INDEX support_ticket_updated ON support_ticket(updated_at DESC,id DESC);
CREATE INDEX support_ticket_user_updated ON support_ticket(user_id,updated_at DESC,id DESC);
CREATE TRIGGER support_message_touch AFTER INSERT ON support_message BEGIN
  UPDATE support_ticket SET updated_at=NEW.created_at,
    status=CASE WHEN NEW.author_role='customer' AND status='resolved' THEN 'open'
      WHEN NEW.author_role='admin' AND status='open' THEN 'in_progress' ELSE status END
    WHERE id=NEW.ticket_id;
END;

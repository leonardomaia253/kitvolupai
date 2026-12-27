CREATE TABLE support_ticket (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  request_key TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('account','billing','technical','other')),
  subject TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','in_progress','resolved')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(user_id, request_key)
);
CREATE INDEX support_ticket_user_created ON support_ticket(user_id,created_at DESC);
CREATE INDEX support_ticket_status_created ON support_ticket(status,created_at DESC);
CREATE INDEX support_ticket_created ON support_ticket(created_at DESC,id DESC);

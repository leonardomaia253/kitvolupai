-- Defer removal of a user's solo workspaces until Better Auth confirms the
-- account deletion. If deletion fails, the workspace and its data stay intact.
CREATE TABLE IF NOT EXISTS pending_user_workspace_deletion (
  user_id TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  PRIMARY KEY (user_id, organization_id)
);

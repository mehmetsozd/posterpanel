-- Small key/value store for things configured from the UI (OAuth tokens,
-- connection state) so they never have to be hand-edited into .env.
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

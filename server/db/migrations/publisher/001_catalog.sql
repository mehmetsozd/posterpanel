-- Local cache of the Drive catalog (<root>/products/<CODE>/manifest.json).
-- Drive stays the source of truth; this makes listing/search instant and
-- lets a sync download only manifests that changed.
CREATE TABLE catalog (
  code TEXT PRIMARY KEY,
  folder_id TEXT NOT NULL,
  manifest_file_id TEXT NOT NULL,
  manifest_modified TEXT NOT NULL,
  manifest_json TEXT NOT NULL,
  publish_file_id TEXT,
  publish_modified TEXT,
  publish_json TEXT,
  synced_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

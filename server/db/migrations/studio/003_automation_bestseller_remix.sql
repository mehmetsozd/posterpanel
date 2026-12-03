-- Automation batches, best sellers, Etsy publish mirror and the remix line.

-- A batch groups the products of one "full automation" run (an upload, a set
-- of approved remixes, or a hand-picked selection) so the wizard and the
-- progress board know which products belong together.
CREATE TABLE batches (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'upload' CHECK (source IN ('upload', 'remix', 'selection')),
  started_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

ALTER TABLE products ADD COLUMN batch_id TEXT;
ALTER TABLE products ADD COLUMN is_best_seller INTEGER NOT NULL DEFAULT 0;
ALTER TABLE products ADD COLUMN best_seller_at TEXT;
-- Where the artwork came from: NULL = uploaded by hand,
-- { "type": "remix", "remixId", "sourceId", "sourceTitle" } = new version of a
-- product in poster-otomasyon's archive.
ALTER TABLE products ADD COLUMN origin_json TEXT;
-- Copy of the publisher's publish.json (read from Drive, never from Etsy).
ALTER TABLE products ADD COLUMN publish_json TEXT;

CREATE INDEX idx_products_batch ON products (batch_id);
CREATE INDEX idx_products_best_seller ON products (is_best_seller);

-- A remix = "make a new, different version of archived product <source_id>".
-- source_id points at poster-otomasyon's pinterest_references.id; that
-- database is only ever read.
CREATE TABLE remixes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_id INTEGER NOT NULL,
  set_size INTEGER NOT NULL CHECK (set_size IN (1, 2, 3)),
  orientation TEXT NOT NULL CHECK (orientation IN ('vertical', 'horizontal', 'square')),
  source_title TEXT NOT NULL DEFAULT '',
  source_best_seller INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'generating', 'ready', 'failed', 'approved')),
  options_json TEXT NOT NULL DEFAULT '{}',
  error TEXT,
  job_id INTEGER,
  product_code TEXT,
  cost_usd REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE remix_pieces (
  remix_id INTEGER NOT NULL REFERENCES remixes (id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  file TEXT,
  width INTEGER,
  height INTEGER,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'generating', 'done', 'failed')),
  error TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (remix_id, position)
);

CREATE INDEX idx_remixes_source ON remixes (source_id);
CREATE INDEX idx_remixes_status ON remixes (status, id);

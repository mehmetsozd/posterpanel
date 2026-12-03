-- A product = one Etsy listing: a single artwork or a 2/3/6-piece set.
-- `code` is random (not sequential) because it ends up in Drive folder names
-- and SKUs; a running counter would leak catalogue size and ordering.
CREATE TABLE products (
  code TEXT PRIMARY KEY,
  set_size INTEGER NOT NULL CHECK (set_size IN (1, 2, 3, 6)),
  orientation TEXT NOT NULL CHECK (orientation IN ('vertical', 'horizontal', 'square')),
  label TEXT NOT NULL DEFAULT '',
  skip_upscale INTEGER NOT NULL DEFAULT 0,
  skip_video INTEGER NOT NULL DEFAULT 0,
  video_style TEXT,
  autopilot INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  archived_at TEXT
);

CREATE TABLE product_artworks (
  product_code TEXT NOT NULL REFERENCES products (code) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  source_file TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  upscaled_file TEXT,
  PRIMARY KEY (product_code, position)
);

-- One row per pipeline stage. Job-driven stages move pending → queued →
-- running → done/failed; `skipped` is an explicit operator choice.
CREATE TABLE product_stages (
  product_code TEXT NOT NULL REFERENCES products (code) ON DELETE CASCADE,
  stage TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'queued', 'running', 'done', 'failed', 'skipped')),
  error TEXT,
  meta_json TEXT,
  job_id INTEGER,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (product_code, stage)
);

-- Selected mockups (ids from poster-otomasyon's mockups table), in listing order.
CREATE TABLE product_mockups (
  product_code TEXT NOT NULL REFERENCES products (code) ON DELETE CASCADE,
  mockup_id INTEGER NOT NULL,
  position INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'running', 'done', 'failed')),
  rendered_file TEXT,
  error TEXT,
  PRIMARY KEY (product_code, mockup_id)
);

CREATE TABLE product_content (
  product_code TEXT PRIMARY KEY REFERENCES products (code) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  alt_text TEXT NOT NULL DEFAULT '',
  section_name TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Per-shop curation of the shared PSD library: which mockups this shop uses.
CREATE TABLE library_prefs (
  mockup_id INTEGER PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 1,
  favorite INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX idx_products_archived ON products (archived_at, created_at);

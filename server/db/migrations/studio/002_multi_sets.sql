-- "Multi" products: one listing that carries several sets of 3 (art images
-- grouped by set_index), optional ready-made listing images sent as-is, mockups
-- aimed at a specific set or single image, and up to two videos.

ALTER TABLE products ADD COLUMN kind TEXT NOT NULL DEFAULT 'standard' CHECK (kind IN ('standard', 'multi'));
-- [{ "setIndex": 1, "style": "<video style id>" }, …] — multi products only.
ALTER TABLE products ADD COLUMN videos_json TEXT NOT NULL DEFAULT '[]';

-- role: 'art' goes into mockups/videos; 'ready' is a finished listing image.
ALTER TABLE product_artworks ADD COLUMN role TEXT NOT NULL DEFAULT 'art' CHECK (role IN ('art', 'ready'));
ALTER TABLE product_artworks ADD COLUMN set_index INTEGER;

-- Listing images. A row is either a mockup render (mockup_id) aimed at a
-- target, or a ready image (mockup_id NULL). Targets:
--   all          standard product: every artwork, as before
--   set:<n>      multi: the three images of set n
--   art:<pos>    multi: one art image in a single-frame mockup
--   ready:<pos>  multi: a ready image, used as-is
-- The old primary key (product, mockup) is gone: the same 3-frame mockup can
-- now be used for several sets.
CREATE TABLE product_mockups_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_code TEXT NOT NULL REFERENCES products (code) ON DELETE CASCADE,
  mockup_id INTEGER,
  target TEXT NOT NULL DEFAULT 'all',
  position INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'running', 'done', 'failed')),
  rendered_file TEXT,
  error TEXT
);

INSERT INTO product_mockups_v2 (product_code, mockup_id, target, position, status, rendered_file, error)
  SELECT product_code, mockup_id, 'all', position, status, rendered_file, error FROM product_mockups ORDER BY product_code, position;

DROP TABLE product_mockups;
ALTER TABLE product_mockups_v2 RENAME TO product_mockups;
CREATE INDEX idx_product_mockups_product ON product_mockups (product_code, position);

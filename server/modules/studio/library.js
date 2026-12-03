import fs from "node:fs/promises";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { dataDir } from "../../config/paths.js";
import { getDb } from "../../db/database.js";
import { AppError } from "../../core/errors.js";
import { posterDatabasePath, posterRoot, posterStorageDir } from "./config.js";
import { ensureThumb } from "./thumbs.js";

// Read-only bridge to poster-otomasyon's mockup library. We never write to its
// database or files; per-shop curation lives in our own library_prefs table.

const CACHE_MS = 60_000;
const thumbDir = path.join(dataDir, "cache", "library");
let cache = { at: 0, rows: [] };

function loadPosterMockups() {
  if (Date.now() - cache.at < CACHE_MS) return cache.rows;
  const db = new DatabaseSync(posterDatabasePath, { readOnly: true });
  try {
    const rows = db
      .prepare(
        `SELECT id, name, orientation, format, psd_path, preview_path, smart_object_name, set_size
         FROM mockups WHERE status = 'active' ORDER BY id`
      )
      .all();
    cache = { at: Date.now(), rows };
    return rows;
  } finally {
    db.close();
  }
}

function prefsMap() {
  const map = new Map();
  for (const row of getDb().prepare("SELECT * FROM library_prefs").all()) map.set(row.mockup_id, row);
  return map;
}

function toDto(row, prefs) {
  const pref = prefs.get(row.id);
  return {
    id: row.id,
    name: row.name,
    orientation: row.orientation,
    format: row.format,
    setSize: row.set_size,
    enabled: pref ? Boolean(pref.enabled) : true,
    favorite: pref ? Boolean(pref.favorite) : false,
    thumbUrl: `/api/studio/library/${row.id}/thumb`
  };
}

export function listLibrary({ orientation, setSize, onlyEnabled } = {}) {
  const prefs = prefsMap();
  return loadPosterMockups()
    .filter((r) => !orientation || r.orientation === orientation)
    .filter((r) => !setSize || r.set_size === Number(setSize))
    .map((r) => toDto(r, prefs))
    .filter((m) => !onlyEnabled || m.enabled);
}

export function librarySummary() {
  const all = listLibrary();
  const groups = {};
  for (const m of all) {
    const key = `${m.orientation}:${m.setSize}`;
    groups[key] ||= { orientation: m.orientation, setSize: m.setSize, total: 0, enabled: 0 };
    groups[key].total += 1;
    if (m.enabled) groups[key].enabled += 1;
  }
  return Object.values(groups);
}

export function getMockup(id) {
  const row = loadPosterMockups().find((r) => r.id === Number(id));
  if (!row) return null;
  return {
    ...toDto(row, prefsMap()),
    psdPath: resolvePosterPath(row.psd_path),
    previewPath: resolvePosterPath(row.preview_path),
    smartObjectName: row.smart_object_name
  };
}

export function setLibraryPref(id, { enabled, favorite }) {
  if (!getMockup(id)) throw new AppError("Mockup bulunamadı.", 404);
  const current = prefsMap().get(Number(id)) || { enabled: 1, favorite: 0 };
  getDb()
    .prepare(
      `INSERT INTO library_prefs (mockup_id, enabled, favorite) VALUES (?, ?, ?)
       ON CONFLICT (mockup_id) DO UPDATE SET enabled = excluded.enabled, favorite = excluded.favorite`
    )
    .run(
      Number(id),
      enabled === undefined ? current.enabled : enabled ? 1 : 0,
      favorite === undefined ? current.favorite : favorite ? 1 : 0
    );
  return toDto(loadPosterMockups().find((r) => r.id === Number(id)), prefsMap());
}

export async function libraryThumb(id) {
  const mockup = getMockup(id);
  if (!mockup) throw new AppError("Mockup bulunamadı.", 404);
  return ensureThumb(mockup.previewPath, path.join(thumbDir, `${mockup.id}.jpg`), 640);
}

// poster-otomasyon stores paths as "/storage/…" relative to its root.
function resolvePosterPath(publicPath) {
  const absolute = path.resolve(posterRoot, String(publicPath).replace(/^\/+/, ""));
  if (!absolute.startsWith(posterStorageDir)) throw new Error("Mockup yolu poster-otomasyon/storage dışında.");
  return absolute;
}

// ── Video mockup styles ────────────────────────────────────────────────────
// Same conventions as poster-otomasyon:
//   single vertical/horizontal → storage/videomockup/<orientation>.psd, layer "ARTWORK"
//   single square              → storage/video/Square/<style>.psd|psb, layer "Artwork"
//   2/3/6-piece                → storage/video/<n>/<style>.psd, layers below
export const MULTI_PIECE_VIDEO_LAYERS = {
  2: ["Left Frame", "Right Frame"],
  3: ["Left Frame", "Center Frame", "Right Frame"],
  6: ["Frame 1", "Frame 2", "Frame 3", "Frame 4", "Frame 5", "Frame 6"]
};

export function videoNeedsStyle(product) {
  return product.setSize > 1 || product.orientation === "square";
}

export async function listVideoStyles(setSize, orientation) {
  let dir;
  let extensions;
  if (setSize > 1) {
    dir = path.join(posterStorageDir, "video", String(setSize));
    extensions = [".psd"];
  } else if (orientation === "square") {
    dir = path.join(posterStorageDir, "video", "Square");
    extensions = [".psd", ".psb"];
  } else {
    return [];
  }
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  return entries
    .filter((e) => e.isFile() && extensions.includes(path.extname(e.name).toLowerCase()))
    .map((e) => ({ id: e.name.replace(/\.(psd|psb)$/i, ""), file: path.join(dir, e.name) }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

export async function resolveVideoTemplate(product) {
  if (!videoNeedsStyle(product)) {
    return {
      psdPath: path.join(posterStorageDir, "videomockup", `${product.orientation}.psd`),
      layers: ["ARTWORK"]
    };
  }
  if (!product.videoStyle) throw new Error("Bu ürün için video stili seçilmeli.");
  const style = (await listVideoStyles(product.setSize, product.orientation)).find((s) => s.id === product.videoStyle);
  if (!style) throw new Error(`Video stili bulunamadı: ${product.videoStyle}`);
  return {
    psdPath: style.file,
    layers: product.setSize > 1 ? MULTI_PIECE_VIDEO_LAYERS[product.setSize] : ["Artwork"]
  };
}

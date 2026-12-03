// Read-only view of the main shop's catalogue (poster-otomasyon's
// pinterest_references table + files) as raw material for remixes. Nothing in
// that project is ever written; our own bookkeeping lives in `remixes`.

import fs from "node:fs/promises";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { dataDir } from "../../../config/paths.js";
import { getDb, parseJson } from "../../../db/database.js";
import { AppError } from "../../../core/errors.js";
import { posterDatabasePath, posterRoot, posterStorageDir } from "../config.js";
import { ensureThumb } from "../thumbs.js";

const thumbDir = path.join(dataDir, "cache", "remix-sources");
const SET_SIZES = [1, 2, 3];
const COLUMNS = `id, set_size, orientation, ai_title, is_best_seller, is_archived, etsy_listing_id, created_at,
  generated_image_path, upscaled_image_path, additional_artwork_paths_json, additional_upscaled_paths_json`;

function withPosterDb(fn) {
  let db;
  try {
    db = new DatabaseSync(posterDatabasePath, { readOnly: true });
  } catch (error) {
    throw new AppError(`poster-otomasyon veritabanı açılamadı (${posterDatabasePath}): ${error.message}`, 409);
  }
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

// poster-otomasyon stores "/storage/…" paths relative to its root.
function resolvePosterPath(publicPath) {
  if (!publicPath) return null;
  const absolute = path.resolve(posterRoot, String(publicPath).replace(/^\/+/, ""));
  return absolute.startsWith(posterStorageDir + path.sep) ? absolute : null;
}

// Piece files in set order. The original upload ("generated") is preferred
// over the 4× upscale: it is what the design looked like and is far smaller.
function pieceFiles(row) {
  const originals = [row.generated_image_path, ...parseJson(row.additional_artwork_paths_json, [])];
  const upscaled = [row.upscaled_image_path, ...parseJson(row.additional_upscaled_paths_json, [])];
  const count = Math.max(originals.filter(Boolean).length, upscaled.filter(Boolean).length);
  const files = [];
  for (let i = 0; i < count; i++) files.push(resolvePosterPath(originals[i]) || resolvePosterPath(upscaled[i]));
  return files;
}

// { sourceId → [{ id, status, productCode }] } for everything we already made.
function remixIndex() {
  const index = new Map();
  for (const row of getDb().prepare("SELECT id, source_id, status, product_code FROM remixes ORDER BY id").all()) {
    if (!index.has(row.source_id)) index.set(row.source_id, []);
    index.get(row.source_id).push({ id: row.id, status: row.status, productCode: row.product_code });
  }
  return index;
}

function toDto(row, index) {
  return {
    id: row.id,
    setSize: row.set_size,
    orientation: row.orientation || "vertical",
    title: row.ai_title || "",
    bestSeller: Boolean(row.is_best_seller),
    archived: Boolean(row.is_archived),
    listed: Boolean(row.etsy_listing_id),
    createdAt: row.created_at,
    pieces: Array.from({ length: row.set_size }, (_, i) => ({ position: i + 1, thumbUrl: `/api/studio/remix/sources/${row.id}/thumb/${i + 1}` })),
    remixes: index.get(row.id) || []
  };
}

// filter.state: "all" | "new" (never remixed) | "remixed"
export function listSources({ q = "", bestSeller = false, setSize, orientation, state = "all", scope = "archived", page = 1, pageSize = 60 } = {}) {
  const index = remixIndex();
  const where = [`set_size IN (${SET_SIZES.join(",")})`, "(generated_image_path IS NOT NULL OR upscaled_image_path IS NOT NULL)"];
  const params = [];
  if (scope === "archived") where.push("COALESCE(is_archived, 0) = 1");
  if (bestSeller) where.push("is_best_seller = 1");
  if (SET_SIZES.includes(Number(setSize))) {
    where.push("set_size = ?");
    params.push(Number(setSize));
  }
  if (["vertical", "horizontal", "square"].includes(orientation)) {
    where.push("orientation = ?");
    params.push(orientation);
  }
  const done = [...index.keys()].map(Number).filter(Number.isInteger);
  if (state === "new" && done.length) where.push(`id NOT IN (${done.join(",")})`);
  if (state === "remixed") where.push(done.length ? `id IN (${done.join(",")})` : "0");
  const search = String(q).trim();
  if (search) {
    where.push("(CAST(id AS TEXT) = ? OR ai_title LIKE ? OR CAST(etsy_listing_id AS TEXT) = ?)");
    params.push(search.replace(/^#/, ""), `%${search.replace(/[%_]/g, "")}%`, search);
  }
  const size = Math.min(Math.max(Number(pageSize) || 60, 1), 200);
  const offset = (Math.max(Number(page) || 1, 1) - 1) * size;
  const clause = where.join(" AND ");

  return withPosterDb((db) => {
    const total = db.prepare(`SELECT COUNT(*) AS n FROM pinterest_references WHERE ${clause}`).get(...params).n;
    const rows = db
      .prepare(`SELECT ${COLUMNS} FROM pinterest_references WHERE ${clause} ORDER BY is_best_seller DESC, id DESC LIMIT ? OFFSET ?`)
      .all(...params, size, offset);
    const facets = db
      .prepare(
        `SELECT COUNT(*) AS total, SUM(is_best_seller) AS bestSellers FROM pinterest_references
         WHERE set_size IN (${SET_SIZES.join(",")}) AND COALESCE(is_archived, 0) = 1`
      )
      .get();
    return {
      sources: rows.map((row) => toDto(row, index)),
      total,
      page: Math.floor(offset / size) + 1,
      pageSize: size,
      facets: { total: facets.total || 0, bestSellers: facets.bestSellers || 0, remixed: done.length }
    };
  });
}

export function getSource(id) {
  const row = withPosterDb((db) => db.prepare(`SELECT ${COLUMNS} FROM pinterest_references WHERE id = ?`).get(Number(id)));
  if (!row) throw new AppError(`Kaynak ürün bulunamadı: #${id}`, 404);
  if (!SET_SIZES.includes(row.set_size)) throw new AppError(`#${id} ${row.set_size}'li set; sadece tekli, 2'li ve 3'lü ürünler destekleniyor.`, 422);
  return { ...toDto(row, remixIndex()), files: pieceFiles(row) };
}

export async function sourceThumb(id, position) {
  const source = getSource(id);
  const file = source.files[Number(position) - 1];
  if (!file) throw new AppError("Kaynak görsel yok.", 404);
  try {
    await fs.access(file);
  } catch {
    throw new AppError("Kaynak görsel dosyası diskte bulunamadı.", 404);
  }
  return ensureThumb(file, path.join(thumbDir, `${source.id}-${position}.jpg`), 640);
}

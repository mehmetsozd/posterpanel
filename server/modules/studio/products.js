import crypto from "node:crypto";
import path from "node:path";
import { readEnv } from "../../config/env.js";
import { getDb, parseJson } from "../../db/database.js";
import { AppError } from "../../core/errors.js";
import { publish } from "../../core/events.js";
import { getMockup, videoNeedsStyle } from "./library.js";
import { fileUrl } from "./workspace.js";
import { nextStep } from "./rules.js";

export const STAGES = ["upscale", "export", "mockups", "video", "content", "audit", "drive"];
export const TAG_MAX_COUNT = 13;
export const TAG_MAX_LENGTH = 20;
export const TITLE_MAX_LENGTH = 140;
export const MAX_MOCKUPS = 20;
export const MULTI_SET_SIZE = 3;
export const MAX_VIDEOS = 2;

// No 0/O/1/I/L — codes get read aloud and typed.
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function now() {
  return new Date().toISOString();
}

export function generateCode() {
  const db = getDb();
  for (let attempt = 0; attempt < 20; attempt++) {
    const bytes = crypto.randomBytes(6);
    const code = [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
    if (!db.prepare("SELECT 1 FROM products WHERE code = ?").get(code)) return code;
  }
  throw new Error("Benzersiz ürün kodu üretilemedi.");
}

// kind "multi": artworks carry role ('art' | 'ready') and setIndex; upscale and
// export never run (images are used exactly as uploaded) and ready images go
// straight into the listing image list.
export function createProduct({ code, setSize, orientation, artworks, kind = "standard", batchId = null, origin = null }) {
  const db = getDb();
  const multi = kind === "multi";
  db.exec("BEGIN");
  try {
    db.prepare("INSERT INTO products (code, set_size, orientation, kind, skip_upscale, batch_id, origin_json) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
      code,
      setSize,
      orientation,
      kind,
      multi ? 1 : 0,
      batchId,
      origin ? JSON.stringify(origin) : null
    );
    const insertArt = db.prepare(
      "INSERT INTO product_artworks (product_code, position, source_file, width, height, role, set_index) VALUES (?, ?, ?, ?, ?, ?, ?)"
    );
    artworks.forEach((a, i) => insertArt.run(code, i + 1, a.sourceFile, a.width, a.height, a.role || "art", a.setIndex ?? null));
    const insertStage = db.prepare("INSERT INTO product_stages (product_code, stage, status) VALUES (?, ?, ?)");
    for (const stage of STAGES) insertStage.run(code, stage, multi && (stage === "upscale" || stage === "export") ? "skipped" : "pending");
    if (multi) {
      const insertReady = db.prepare(
        "INSERT INTO product_mockups (product_code, mockup_id, target, position, status, rendered_file) VALUES (?, NULL, ?, ?, 'done', ?)"
      );
      let position = 0;
      artworks.forEach((a, i) => a.role === "ready" && insertReady.run(code, `ready:${i + 1}`, ++position, a.sourceFile));
    }
    db.prepare("INSERT INTO product_content (product_code) VALUES (?)").run(code);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return emitProduct(code);
}

export function getProductRow(code) {
  const row = getDb().prepare("SELECT * FROM products WHERE code = ?").get(code);
  if (!row) throw new AppError(`Ürün bulunamadı: ${code}`, 404);
  return row;
}

export function getProduct(code) {
  return toDto(getProductRow(code));
}

const VIEWS = {
  active: "p.archived_at IS NULL AND s.status != 'done'",
  sent: "p.archived_at IS NULL AND s.status = 'done'",
  // Like poster-otomasyon: starred products stay listed even when archived.
  bestseller: "p.is_best_seller = 1",
  archived: "p.archived_at IS NOT NULL"
};

// `q` searches every product (any view) by SKU/code, title, tag or note.
export function listProducts({ view = "active", q = "" } = {}) {
  const search = String(q || "").trim();
  const where = search ? "(p.code LIKE ? OR c.title LIKE ? OR c.tags_json LIKE ? OR p.label LIKE ?)" : VIEWS[view];
  if (!where) throw new AppError("Geçersiz görünüm.", 400);
  const like = `%${search.replace(/[%_]/g, "")}%`;
  const order = view === "bestseller" && !search ? "p.best_seller_at DESC" : "p.created_at DESC";
  const rows = getDb()
    .prepare(
      `SELECT p.* FROM products p
       JOIN product_stages s ON s.product_code = p.code AND s.stage = 'drive'
       LEFT JOIN product_content c ON c.product_code = p.code
       WHERE ${where} ORDER BY ${order} LIMIT 500`
    )
    .all(...(search ? [like, like, like, like] : []));
  return rows.map(toDto);
}

export function listBatchProducts(batchId) {
  return getDb().prepare("SELECT * FROM products WHERE batch_id = ? ORDER BY created_at, rowid").all(batchId).map(toDto);
}

export function productCounts() {
  const row = getDb()
    .prepare(
      `SELECT
         SUM(CASE WHEN p.archived_at IS NULL AND s.status != 'done' THEN 1 ELSE 0 END) AS active,
         SUM(CASE WHEN p.archived_at IS NULL AND s.status = 'done' THEN 1 ELSE 0 END) AS sent,
         SUM(CASE WHEN p.is_best_seller = 1 THEN 1 ELSE 0 END) AS bestseller,
         SUM(CASE WHEN p.archived_at IS NOT NULL THEN 1 ELSE 0 END) AS archived
       FROM products p JOIN product_stages s ON s.product_code = p.code AND s.stage = 'drive'`
    )
    .get();
  return { active: row.active || 0, sent: row.sent || 0, bestseller: row.bestseller || 0, archived: row.archived || 0 };
}

const PATCHABLE = {
  label: (v) => String(v ?? "").slice(0, 120),
  skipUpscale: (v) => (v ? 1 : 0),
  skipVideo: (v) => (v ? 1 : 0),
  videoStyle: (v) => (v ? String(v) : null),
  autopilot: (v) => (v ? 1 : 0),
  videos: (v) => JSON.stringify(v || [])
};
const COLUMN = {
  label: "label",
  skipUpscale: "skip_upscale",
  skipVideo: "skip_video",
  videoStyle: "video_style",
  autopilot: "autopilot",
  videos: "videos_json"
};

export function updateProduct(code, patch) {
  getProductRow(code);
  const sets = [];
  const params = [];
  for (const [key, normalize] of Object.entries(PATCHABLE)) {
    if (patch[key] === undefined) continue;
    sets.push(`${COLUMN[key]} = ?`);
    params.push(normalize(patch[key]));
  }
  if (sets.length) {
    getDb().prepare(`UPDATE products SET ${sets.join(", ")}, updated_at = ? WHERE code = ?`).run(...params, now(), code);
  }
  return emitProduct(code);
}

export function setArchived(code, archived) {
  getProductRow(code);
  getDb().prepare("UPDATE products SET archived_at = ?, autopilot = 0, updated_at = ? WHERE code = ?").run(archived ? now() : null, now(), code);
  return emitProduct(code);
}

export function setBestSeller(code, on) {
  getProductRow(code);
  getDb()
    .prepare("UPDATE products SET is_best_seller = ?, best_seller_at = ?, updated_at = ? WHERE code = ?")
    .run(on ? 1 : 0, on ? now() : null, now(), code);
  return emitProduct(code);
}

export function setBatch(code, batchId) {
  getDb().prepare("UPDATE products SET batch_id = ?, updated_at = ? WHERE code = ?").run(batchId, now(), code);
}

// Mirror of the publisher's publish.json (null clears it). Returns true when
// the stored copy actually changed.
export function setPublishRecord(code, record) {
  const next = record ? JSON.stringify(record) : null;
  const row = getDb().prepare("SELECT publish_json FROM products WHERE code = ?").get(code);
  if (!row || row.publish_json === next) return false;
  getDb().prepare("UPDATE products SET publish_json = ? WHERE code = ?").run(next, code);
  emitProduct(code);
  return true;
}

export function deleteProduct(code) {
  getProductRow(code);
  getDb().prepare("DELETE FROM products WHERE code = ?").run(code);
  publish("product.deleted", { code });
}

// ── Stages ──────────────────────────────────────────────────────────────────

export function getStage(code, stage) {
  const row = getDb().prepare("SELECT * FROM product_stages WHERE product_code = ? AND stage = ?").get(code, stage);
  return row ? { status: row.status, error: row.error, meta: parseJson(row.meta_json), jobId: row.job_id } : null;
}

export function setStage(code, stage, status, { error = null, meta, jobId } = {}) {
  const sets = ["status = ?", "error = ?", "updated_at = ?"];
  const params = [status, error, now()];
  if (meta !== undefined) {
    sets.push("meta_json = ?");
    params.push(meta == null ? null : JSON.stringify(meta));
  }
  if (jobId !== undefined) {
    sets.push("job_id = ?");
    params.push(jobId);
  }
  getDb().prepare(`UPDATE product_stages SET ${sets.join(", ")} WHERE product_code = ? AND stage = ?`).run(...params, code, stage);
  getDb().prepare("UPDATE products SET updated_at = ? WHERE code = ?").run(now(), code);
  return emitProduct(code);
}

// Changing an upstream artefact invalidates everything built from it.
const DOWNSTREAM = {
  upscale: ["export", "mockups", "video", "audit", "drive"],
  export: ["audit", "drive"],
  mockups: ["audit", "drive"],
  video: ["audit", "drive"],
  content: ["audit", "drive"],
  audit: ["drive"]
};

export function invalidateDownstream(code, stage) {
  const targets = DOWNSTREAM[stage] || [];
  const db = getDb();
  for (const target of targets) {
    const current = getStage(code, target);
    if (current && current.status === "done") {
      db.prepare("UPDATE product_stages SET status = 'pending', error = NULL, updated_at = ? WHERE product_code = ? AND stage = ?").run(now(), code, target);
    }
  }
  if (targets.includes("mockups")) {
    db.prepare("UPDATE product_mockups SET status = 'pending', error = NULL WHERE product_code = ? AND status = 'done' AND mockup_id IS NOT NULL").run(code);
  }
}

// ── Artworks ────────────────────────────────────────────────────────────────

export function listArtworks(code) {
  return getDb().prepare("SELECT * FROM product_artworks WHERE product_code = ? ORDER BY position").all(code);
}

// Images that go into mockups and videos (multi products also have 'ready' ones).
export function listArtImages(code) {
  return listArtworks(code).filter((a) => a.role === "art");
}

// Multi products: { setIndex → art rows in position order }.
export function setsOf(code) {
  const sets = new Map();
  for (const art of listArtImages(code)) {
    if (art.set_index == null) continue;
    if (!sets.has(art.set_index)) sets.set(art.set_index, []);
    sets.get(art.set_index).push(art);
  }
  return new Map([...sets].sort((a, b) => a[0] - b[0]));
}

export function setArtworkUpscaled(code, position, file) {
  getDb().prepare("UPDATE product_artworks SET upscaled_file = ? WHERE product_code = ? AND position = ?").run(file, code, position);
}

// Regroups a multi product's art images: { position → setIndex }. Every set
// must end up with exactly three images and sets are renumbered 1..n in the
// order given. Mockups and videos built from sets are re-rendered.
export function setArtworkSets(code, assignments) {
  const product = getProduct(code);
  if (product.kind !== "multi") throw new AppError("Set düzeni sadece çoklu set ürünlerinde var.", 400);
  const art = listArtImages(code);
  const wanted = new Map(Object.entries(assignments || {}).map(([pos, set]) => [Number(pos), Number(set)]));
  if (art.some((a) => !Number.isInteger(wanted.get(a.position)) || wanted.get(a.position) < 1)) {
    throw new AppError("Her görsel için bir set numarası gerekli.", 422);
  }
  const order = [...new Set(art.map((a) => wanted.get(a.position)))].sort((a, b) => a - b);
  for (const set of order) {
    const count = art.filter((a) => wanted.get(a.position) === set).length;
    if (count !== MULTI_SET_SIZE) throw new AppError(`Set ${set} içinde ${count} görsel var; her sette tam ${MULTI_SET_SIZE} olmalı.`, 422);
  }
  const renumber = new Map(order.map((set, i) => [set, i + 1]));
  const db = getDb();
  db.exec("BEGIN");
  try {
    const update = db.prepare("UPDATE product_artworks SET set_index = ? WHERE product_code = ? AND position = ?");
    for (const a of art) update.run(renumber.get(wanted.get(a.position)), code, a.position);
    // Mockups aimed at sets that no longer exist are dropped; the rest re-render.
    for (const row of listProductMockups(code)) {
      const set = row.target.startsWith("set:") ? Number(row.target.slice(4)) : null;
      if (set == null) continue;
      if (set > order.length) db.prepare("DELETE FROM product_mockups WHERE id = ?").run(row.id);
      else db.prepare("UPDATE product_mockups SET status = 'pending', error = NULL WHERE id = ?").run(row.id);
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  renumberPositions(code);
  const videos = parseJson(getProductRow(code).videos_json, []).filter((v) => v.setIndex <= order.length);
  updateProduct(code, { videos });
  syncMockupStage(code);
  for (const stage of ["mockups", "video"]) {
    if (getStage(code, stage).status === "done") setStage(code, stage, "pending");
  }
  invalidateDownstream(code, "mockups");
  invalidateDownstream(code, "video");
  return emitProduct(code);
}

// Multi products: appends images after creation. `items` are already stored
// files ({ sourceFile, width, height, role }); art images arrive in threes and
// become new sets after the existing ones, ready images join the end of the
// listing image list. Existing renders are untouched.
export function addArtworks(code, items) {
  const product = getProduct(code);
  if (product.kind !== "multi") throw new AppError("Görsel ekleme sadece çoklu set ürünlerinde var.", 400);
  const db = getDb();
  const existing = listArtworks(code);
  let position = existing.reduce((max, a) => Math.max(max, a.position), 0);
  let setIndex = existing.reduce((max, a) => Math.max(max, a.set_index || 0), 0);
  let artInSet = MULTI_SET_SIZE;
  db.exec("BEGIN");
  try {
    const insertArt = db.prepare(
      "INSERT INTO product_artworks (product_code, position, source_file, width, height, role, set_index) VALUES (?, ?, ?, ?, ?, ?, ?)"
    );
    const insertReady = db.prepare(
      "INSERT INTO product_mockups (product_code, mockup_id, target, position, status, rendered_file) VALUES (?, NULL, ?, ?, 'done', ?)"
    );
    for (const item of items) {
      position += 1;
      if (item.role === "ready") {
        insertArt.run(code, position, item.sourceFile, item.width, item.height, "ready", null);
        insertReady.run(code, `ready:${position}`, 10_000 + position, item.sourceFile);
      } else {
        if (artInSet === MULTI_SET_SIZE) {
          setIndex += 1;
          artInSet = 0;
        }
        artInSet += 1;
        insertArt.run(code, position, item.sourceFile, item.width, item.height, "art", setIndex);
      }
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  renumberPositions(code);
  syncMockupStage(code);
  invalidateDownstream(code, "mockups");
  return emitProduct(code);
}

// Next free workspace position for files added to an existing product.
export function nextArtworkPosition(code) {
  return listArtworks(code).reduce((max, a) => Math.max(max, a.position), 0) + 1;
}

// Multi products: deletes one set (its images, the mockups aimed at the set or
// at its single images, its video). Later sets move up by one; their renders
// stay valid. Returns the source files to remove from the workspace.
export function removeSet(code, setIndex) {
  const product = getProduct(code);
  if (product.kind !== "multi") throw new AppError("Set silme sadece çoklu set ürünlerinde var.", 400);
  const sets = setsOf(code);
  const n = Number(setIndex);
  if (!sets.has(n)) throw new AppError(`Set ${n} yok.`, 404);
  if (sets.size === 1) throw new AppError("Üründe en az bir set kalmalı.", 422);
  for (const stage of ["mockups", "video"]) {
    if (["queued", "running"].includes(getStage(code, stage).status)) throw new AppError("Mockup ya da video çalışırken set silinemez.", 409);
  }
  const removed = sets.get(n);
  const positions = new Set(removed.map((a) => a.position));
  const db = getDb();
  db.exec("BEGIN");
  try {
    for (const row of listProductMockups(code)) {
      const [kind, arg] = row.target.split(":");
      const k = Number(arg);
      if ((kind === "set" && k === n) || (kind === "art" && positions.has(k))) {
        db.prepare("DELETE FROM product_mockups WHERE id = ?").run(row.id);
      } else if (kind === "set" && k > n) {
        db.prepare("UPDATE product_mockups SET target = ? WHERE id = ?").run(`set:${k - 1}`, row.id);
      }
    }
    for (const pos of positions) db.prepare("DELETE FROM product_artworks WHERE product_code = ? AND position = ?").run(code, pos);
    db.prepare("UPDATE product_artworks SET set_index = set_index - 1 WHERE product_code = ? AND set_index > ?").run(code, n);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  renumberPositions(code);
  syncMockupStage(code);
  const videos = parseJson(getProductRow(code).videos_json, []);
  const nextVideos = videos.filter((v) => v.setIndex !== n).map((v) => ({ ...v, setIndex: v.setIndex > n ? v.setIndex - 1 : v.setIndex }));
  if (nextVideos.length !== videos.length || nextVideos.some((v, i) => v.setIndex !== videos[i].setIndex)) {
    updateProduct(code, { videos: nextVideos });
    if (getStage(code, "video").status === "done") setStage(code, "video", "pending");
    invalidateDownstream(code, "video");
  }
  invalidateDownstream(code, "mockups");
  return { product: emitProduct(code), files: removed.map((a) => a.source_file) };
}

// Multi products: up to two videos, each made from one set with a 3-piece
// video style.
export function setVideos(code, videos) {
  const product = getProduct(code);
  if (product.kind !== "multi") throw new AppError("Çoklu video sadece çoklu set ürünlerinde var.", 400);
  const list = (Array.isArray(videos) ? videos : []).map((v) => ({ setIndex: Number(v.setIndex), style: v.style ? String(v.style) : null }));
  if (list.length > MAX_VIDEOS) throw new AppError(`Etsy en fazla ${MAX_VIDEOS} video kabul ediyor.`, 422);
  const sets = setsOf(code);
  for (const v of list) if (!sets.has(v.setIndex)) throw new AppError(`Set ${v.setIndex} yok.`, 422);
  updateProduct(code, { videos: list });
  const stage = getStage(code, "video");
  if (stage.status === "done" || stage.status === "failed") setStage(code, "video", "pending");
  invalidateDownstream(code, "video");
  return emitProduct(code);
}

// ── Listing images (mockups + ready images) ────────────────────────────────

export function listProductMockups(code) {
  return getDb().prepare("SELECT * FROM product_mockups WHERE product_code = ? ORDER BY position, id").all(code);
}

function renumberPositions(code) {
  const update = getDb().prepare("UPDATE product_mockups SET position = ? WHERE id = ?");
  listProductMockups(code).forEach((row, i) => update.run(i + 1, row.id));
}

function syncMockupStage(code) {
  const rows = listProductMockups(code);
  const allDone = rows.length > 0 && rows.every((m) => m.status === "done");
  const stage = getStage(code, "mockups");
  if (stage.status !== "running" && stage.status !== "queued") {
    getDb().prepare("UPDATE product_stages SET status = ?, error = NULL WHERE product_code = ? AND stage = 'mockups'").run(allDone ? "done" : "pending", code);
  }
}

// Accepts the legacy id list (standard products) or [{ target, mockupId }].
function normalizeItems(product, input) {
  const items = (Array.isArray(input) ? input : []).map((item) =>
    typeof item === "object" && item !== null
      ? { target: String(item.target || "all"), mockupId: item.mockupId == null ? null : Number(item.mockupId) }
      : { target: "all", mockupId: Number(item) }
  );
  const multi = product.kind === "multi";
  const sets = multi ? setsOf(product.code) : null;
  const art = new Map(listArtworks(product.code).map((a) => [a.position, a]));
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const key = `${item.target}|${item.mockupId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const [kind, arg] = item.target.split(":");
    const n = Number(arg);
    if (kind === "ready") {
      if (!multi || art.get(n)?.role !== "ready") throw new AppError(`Hazır görsel bulunamadı: ${n}`, 422);
      out.push({ target: item.target, mockupId: null });
      continue;
    }
    const mockup = item.mockupId ? getMockup(item.mockupId) : null;
    if (!mockup) throw new AppError(`Mockup bulunamadı: ${item.mockupId}`, 404);
    const expectSize = kind === "set" ? MULTI_SET_SIZE : kind === "art" ? 1 : product.setSize;
    if (kind === "all" && multi) throw new AppError("Çoklu set ürününde her mockup bir sete ya da görsele bağlanmalı.", 422);
    if (kind !== "all" && !multi) throw new AppError("Hedefli mockup sadece çoklu set ürünlerinde var.", 422);
    if (kind === "set" && !sets.has(n)) throw new AppError(`Set ${n} yok.`, 422);
    if (kind === "art" && art.get(n)?.role !== "art") throw new AppError(`Görsel ${n} yok.`, 422);
    if (!["all", "set", "art"].includes(kind)) throw new AppError(`Geçersiz hedef: ${item.target}`, 422);
    if (mockup.orientation !== product.orientation || mockup.setSize !== expectSize) {
      throw new AppError(`"${mockup.name}" bu hedefle uyumsuz (${mockup.orientation}, ${mockup.setSize}'li).`, 422);
    }
    out.push({ target: item.target, mockupId: mockup.id });
  }
  if (out.length > MAX_MOCKUPS) throw new AppError(`Listing'de en fazla ${MAX_MOCKUPS} görsel olabilir.`, 422);
  return out;
}

// Replaces the listing image list (order = listing order). Renders that are
// already done for the same target + mockup are kept.
export function setProductMockups(code, input) {
  const product = getProduct(code);
  const items = normalizeItems(product, input);
  const db = getDb();
  const existing = new Map(listProductMockups(code).map((m) => [`${m.target}|${m.mockup_id}`, m]));
  const art = new Map(listArtworks(code).map((a) => [a.position, a]));
  db.exec("BEGIN");
  try {
    db.prepare("DELETE FROM product_mockups WHERE product_code = ?").run(code);
    const insert = db.prepare(
      "INSERT INTO product_mockups (id, product_code, mockup_id, target, position, status, rendered_file, error) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)"
    );
    items.forEach((item, i) => {
      const prev = existing.get(`${item.target}|${item.mockupId}`);
      if (item.mockupId == null) {
        const source = art.get(Number(item.target.split(":")[1])).source_file;
        insert.run(prev?.id ?? null, code, null, item.target, i + 1, "done", source);
      } else {
        const done = prev?.status === "done";
        insert.run(prev?.id ?? null, code, item.mockupId, item.target, i + 1, done ? "done" : "pending", done ? prev.rendered_file : null);
      }
    });
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  syncMockupStage(code);
  invalidateDownstream(code, "mockups");
  return emitProduct(code);
}

export function setMockupStatus(code, rowId, status, { file, error = null } = {}) {
  getDb()
    .prepare(
      `UPDATE product_mockups SET status = ?, error = ?, rendered_file = COALESCE(?, rendered_file)
       WHERE product_code = ? AND id = ?`
    )
    .run(status, error, file ?? null, code, rowId);
  return emitProduct(code);
}

// ── Content ─────────────────────────────────────────────────────────────────

// Etsy tag rules: ≤13 tags, ≤20 chars, letters/numbers/space/-/'/™©® only.
const TAG_DISALLOWED = /[^\p{L}\p{Nd}\s\-'™©®]/gu;

// Over-long tags are shortened at a word boundary rather than mid-word.
function fitTag(tag) {
  if (tag.length <= TAG_MAX_LENGTH) return tag;
  const cut = tag.slice(0, TAG_MAX_LENGTH + 1);
  const space = cut.lastIndexOf(" ");
  return (space > 3 ? cut.slice(0, space) : tag.slice(0, TAG_MAX_LENGTH)).trim();
}

export function normalizeTags(input) {
  const list = Array.isArray(input) ? input : String(input || "").split(",");
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    const tag = fitTag(String(raw).replace(TAG_DISALLOWED, "").replace(/\s+/g, " ").trim());
    const key = tag.toLocaleLowerCase("en");
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length === TAG_MAX_COUNT) break;
  }
  return out;
}

function contentComplete(c) {
  return Boolean(c.title.trim() && c.description.trim() && c.tags.length > 0);
}

export function getContent(code) {
  const row = getDb().prepare("SELECT * FROM product_content WHERE product_code = ?").get(code);
  const content = {
    title: row?.title || "",
    description: row?.description || "",
    tags: parseJson(row?.tags_json, []),
    altText: row?.alt_text || "",
    sectionName: row?.section_name || "",
    updatedAt: row?.updated_at || null
  };
  return { ...content, complete: contentComplete(content) };
}

export function saveContent(code, input) {
  getProductRow(code);
  const current = getContent(code);
  const next = {
    title: input.title !== undefined ? String(input.title).replace(/\s+/g, " ").trim().slice(0, TITLE_MAX_LENGTH) : current.title,
    description: input.description !== undefined ? String(input.description).slice(0, 60_000) : current.description,
    tags: input.tags !== undefined ? normalizeTags(input.tags) : current.tags,
    altText: input.altText !== undefined ? String(input.altText).slice(0, 500) : current.altText,
    sectionName: input.sectionName !== undefined ? String(input.sectionName).slice(0, 120) : current.sectionName
  };
  getDb()
    .prepare(
      `UPDATE product_content SET title = ?, description = ?, tags_json = ?, alt_text = ?, section_name = ?, updated_at = ?
       WHERE product_code = ?`
    )
    .run(next.title, next.description, JSON.stringify(next.tags), next.altText, next.sectionName, now(), code);
  const changed = JSON.stringify(next) !== JSON.stringify({ title: current.title, description: current.description, tags: current.tags, altText: current.altText, sectionName: current.sectionName });
  if (changed) invalidateDownstream(code, "content");
  getDb()
    .prepare("UPDATE product_stages SET status = ?, error = NULL, updated_at = ? WHERE product_code = ? AND stage = 'content'")
    .run(contentComplete(next) ? "done" : "pending", now(), code);
  return emitProduct(code);
}

// ── DTO ─────────────────────────────────────────────────────────────────────

function toDto(row) {
  const code = row.code;
  const version = row.updated_at;
  const stages = {};
  for (const s of getDb().prepare("SELECT * FROM product_stages WHERE product_code = ?").all(code)) {
    stages[s.stage] = { status: s.status, error: s.error, meta: parseJson(s.meta_json), jobId: s.job_id, updatedAt: s.updated_at };
  }
  const allArtworks = listArtworks(code).map((a) => ({
    position: a.position,
    role: a.role,
    setIndex: a.set_index,
    width: a.width,
    height: a.height,
    upscaled: Boolean(a.upscaled_file),
    thumbUrl: fileUrl(code, `thumbs/art-${a.position}.jpg`, version),
    sourceUrl: fileUrl(code, a.source_file)
  }));
  const byPosition = new Map(allArtworks.map((a) => [a.position, a]));
  const mockups = listProductMockups(code).map((m) => {
    const [kind, arg] = m.target.split(":");
    const base = { id: m.id, target: m.target, targetLabel: targetLabel(kind, arg), position: m.position, status: m.status, error: m.error };
    if (m.mockup_id == null) {
      const art = byPosition.get(Number(arg));
      return { ...base, mockupId: null, name: "Hazır görsel", libraryThumbUrl: art?.thumbUrl || null, thumbUrl: art?.thumbUrl || null, renderedUrl: art?.sourceUrl || null };
    }
    const lib = getMockup(m.mockup_id);
    const thumbName = m.rendered_file ? path.posix.basename(m.rendered_file, ".jpg") : null;
    return {
      ...base,
      mockupId: m.mockup_id,
      name: lib?.name || `#${m.mockup_id} (kütüphanede yok)`,
      libraryThumbUrl: lib?.thumbUrl || null,
      thumbUrl: m.status === "done" && thumbName ? fileUrl(code, `thumbs/mockup-${thumbName}.jpg`, version) : null,
      renderedUrl: m.rendered_file ? fileUrl(code, m.rendered_file, version) : null
    };
  });
  const multi = row.kind === "multi";
  const videos = multi ? parseJson(row.videos_json, []) : [];
  const dto = {
    code,
    kind: row.kind,
    sets: multi ? [...setsOf(code)].map(([index, arts]) => ({ index, positions: arts.map((a) => a.position) })) : [],
    videos: videos.map((v, i) => ({
      ...v,
      url: stages.video?.status === "done" ? fileUrl(code, `video/video-${i + 1}.mp4`, version) : null
    })),
    setSize: row.set_size,
    orientation: row.orientation,
    label: row.label,
    skipUpscale: Boolean(row.skip_upscale),
    skipVideo: Boolean(row.skip_video),
    videoStyle: row.video_style,
    autopilot: Boolean(row.autopilot),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    archivedAt: row.archived_at,
    batchId: row.batch_id,
    bestSeller: Boolean(row.is_best_seller),
    bestSellerAt: row.best_seller_at,
    origin: parseJson(row.origin_json),
    // What the Windows machine reported back through Drive after publishing.
    publish: publishDto(parseJson(row.publish_json)),
    artworks: allArtworks.filter((a) => a.role === "art"),
    readyImages: allArtworks.filter((a) => a.role === "ready"),
    stages,
    mockups,
    content: getContent(code),
    videoUrl: stages.video?.status === "done" && !multi ? fileUrl(code, "video/video.mp4", version) : null,
    aiAvailable: Boolean(readEnv("OPENAI_API_KEY")),
    // Set by the Drive stage; the link sent to digital-download buyers.
    deliveryUrl: stages.drive?.meta?.deliveryUrl || null
  };
  // Sets and square prints pick one of several video templates.
  dto.videoStyleRequired = dto.kind !== "multi" && videoNeedsStyle(dto);
  dto.needsVideoStyle = dto.videoStyleRequired && !dto.skipVideo && !dto.videoStyle;
  dto.next = nextStep(dto);
  return dto;
}

function publishDto(record) {
  if (!record?.listingId) return null;
  return {
    listingId: String(record.listingId),
    state: record.state || "draft",
    publishedAt: record.publishedAt || null,
    warnings: Array.isArray(record.warnings) ? record.warnings.length : 0
  };
}

function targetLabel(kind, arg) {
  if (kind === "set") return `Set ${arg}`;
  if (kind === "art") return `Tekli · ${arg}`;
  if (kind === "ready") return "Hazır";
  return null;
}

export function emitProduct(code) {
  const product = getProduct(code);
  publish("product", product);
  return product;
}

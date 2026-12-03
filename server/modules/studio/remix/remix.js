// Remix line: archived product of the main shop → new, different artwork →
// (operator review) → a normal product in this panel's automation.
//
//   queued → generating → ready → approved (product created)
//                       ↘ failed (retry / regenerate)
// Rejecting a remix deletes it, so its source shows up as "not remixed" again.

import fs from "node:fs/promises";
import path from "node:path";
import { dataDir } from "../../../config/paths.js";
import { getDb, parseJson } from "../../../db/database.js";
import { AppError } from "../../../core/errors.js";
import { publish, subscribe } from "../../../core/events.js";
import { orientationOf, readImageInfo } from "../../../core/images.js";
import { cancelJob, enqueueJob, registerJobHandler } from "../../../core/jobQueue.js";
import { batchFromSelection } from "../batches.js";
import { createProduct, generateCode } from "../products.js";
import { ensureThumb, makeThumb } from "../thumbs.js";
import { ensureProductDirs, productPath } from "../workspace.js";
import { VARIATIONS, buildPrompt, generateImage, imageSize, outputSize, prepareReference, remixSettings } from "./imageAi.js";
import { getSource } from "./sources.js";

export const REMIX_JOB = "studio.remix";
const remixRoot = path.join(dataDir, "remix");
const MAX_PER_REQUEST = 60;

const now = () => new Date().toISOString();
const remixDir = (id) => path.join(remixRoot, String(Number(id)));

function row(id) {
  const found = getDb().prepare("SELECT * FROM remixes WHERE id = ?").get(Number(id));
  if (!found) throw new AppError(`Remix bulunamadı: ${id}`, 404);
  return found;
}

function pieces(id) {
  return getDb().prepare("SELECT * FROM remix_pieces WHERE remix_id = ? ORDER BY position").all(Number(id));
}

function toDto(r) {
  const version = encodeURIComponent(r.updated_at);
  return {
    id: r.id,
    sourceId: r.source_id,
    sourceTitle: r.source_title,
    sourceBestSeller: Boolean(r.source_best_seller),
    setSize: r.set_size,
    orientation: r.orientation,
    status: r.status,
    error: r.error,
    options: parseJson(r.options_json, {}),
    jobId: r.job_id,
    productCode: r.product_code,
    costUsd: r.cost_usd,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    pieces: pieces(r.id).map((p) => ({
      position: p.position,
      status: p.status,
      error: p.error,
      width: p.width,
      height: p.height,
      sourceThumbUrl: `/api/studio/remix/sources/${r.source_id}/thumb/${p.position}`,
      thumbUrl: p.file ? `/api/studio/remix/${r.id}/thumb/${p.position}?v=${version}` : null,
      url: p.file ? `/api/studio/remix/${r.id}/file/${p.position}?v=${version}` : null
    }))
  };
}

function emit(id) {
  const dto = toDto(row(id));
  publish("remix", dto);
  return dto;
}

function setStatus(id, status, { error = null, jobId } = {}) {
  const sets = ["status = ?", "error = ?", "updated_at = ?"];
  const params = [status, error, now()];
  if (jobId !== undefined) {
    sets.push("job_id = ?");
    params.push(jobId);
  }
  getDb().prepare(`UPDATE remixes SET ${sets.join(", ")} WHERE id = ?`).run(...params, Number(id));
  return emit(id);
}

function setPiece(id, position, fields) {
  const keys = Object.keys(fields);
  getDb()
    .prepare(`UPDATE remix_pieces SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE remix_id = ? AND position = ?`)
    .run(...keys.map((k) => fields[k]), Number(id), position);
  getDb().prepare("UPDATE remixes SET updated_at = ? WHERE id = ?").run(now(), Number(id));
}

function cleanOptions(input = {}) {
  const options = {};
  if (input.variation && VARIATIONS[input.variation]) options.variation = input.variation;
  const note = String(input.note || "").trim().slice(0, 600);
  if (note) options.note = note;
  return options;
}

function enqueue(id, title) {
  const job = enqueueJob({ kind: REMIX_JOB, title, subjectType: "remix", subjectId: id, payload: { remixId: id } });
  return setStatus(id, "queued", { jobId: job.id });
}

// ── Queries ─────────────────────────────────────────────────────────────────

export function listRemixes({ view = "open" } = {}) {
  const where = { open: "status != 'approved'", approved: "status = 'approved'", all: "1" }[view];
  if (!where) throw new AppError("Geçersiz görünüm.", 400);
  return getDb().prepare(`SELECT * FROM remixes WHERE ${where} ORDER BY id DESC LIMIT 300`).all().map(toDto);
}

export function remixCounts() {
  const counts = { queued: 0, generating: 0, ready: 0, failed: 0, approved: 0 };
  for (const r of getDb().prepare("SELECT status, COUNT(*) AS n FROM remixes GROUP BY status").all()) counts[r.status] = r.n;
  return counts;
}

export function getRemix(id) {
  return toDto(row(id));
}

// ── Commands ────────────────────────────────────────────────────────────────

export function createRemixes(sourceIds, optionsInput) {
  const settings = remixSettings();
  if (!settings.configured) throw new AppError("OPENAI_API_KEY .env'de tanımlı değil; remix üretilemez.", 409);
  const ids = [...new Set((sourceIds || []).map(Number).filter(Number.isInteger))];
  if (!ids.length) throw new AppError("Kaynak ürün seçilmedi.", 422);
  if (ids.length > MAX_PER_REQUEST) throw new AppError(`Tek seferde en fazla ${MAX_PER_REQUEST} ürün seçilebilir.`, 422);
  const options = cleanOptions(optionsInput);
  const db = getDb();
  const created = [];
  for (const sourceId of ids) {
    const source = getSource(sourceId);
    if (source.files.some((f) => !f)) throw new AppError(`#${sourceId} için kaynak görsel eksik.`, 422);
    const info = db
      .prepare("INSERT INTO remixes (source_id, set_size, orientation, source_title, source_best_seller, options_json) VALUES (?, ?, ?, ?, ?, ?)")
      .run(source.id, source.setSize, source.orientation, source.title, source.bestSeller ? 1 : 0, JSON.stringify(options));
    const id = Number(info.lastInsertRowid);
    const insert = db.prepare("INSERT INTO remix_pieces (remix_id, position) VALUES (?, ?)");
    for (let position = 1; position <= source.setSize; position++) insert.run(id, position);
    created.push(enqueue(id, `Yeni versiyon · #${source.id}`));
  }
  return created;
}

// Regenerates one piece or the whole remix, optionally with a new note/level.
export function regenerateRemix(id, { position = null, ...optionsInput } = {}) {
  const r = row(id);
  if (!["ready", "failed"].includes(r.status)) throw new AppError("Bu remix şu an yeniden üretilemez.", 409);
  const options = { ...parseJson(r.options_json, {}), ...cleanOptions(optionsInput) };
  if (optionsInput.note !== undefined && !String(optionsInput.note).trim()) delete options.note;
  getDb().prepare("UPDATE remixes SET options_json = ? WHERE id = ?").run(JSON.stringify(options), r.id);
  const target = position == null ? pieces(r.id) : pieces(r.id).filter((p) => p.position === Number(position));
  if (!target.length) throw new AppError("Parça bulunamadı.", 404);
  // A set is matched to its first piece, so redoing piece 1 redoes the rest.
  const redo = target.some((p) => p.position === 1) ? pieces(r.id) : target;
  for (const p of redo) setPiece(r.id, p.position, { status: "pending", error: null });
  return enqueue(r.id, `Yeniden üret · #${r.source_id}`);
}

export async function deleteRemix(id) {
  const r = row(id);
  if (r.status === "approved") throw new AppError("Onaylanmış remix silinemez; ürünü Ürünler sayfasından yönet.", 409);
  if (r.status === "generating") throw new AppError("Üretim sürüyor; önce işi iptal et ya da bitmesini bekle.", 409);
  if (r.status === "queued" && r.job_id) {
    try {
      cancelJob(r.job_id);
    } catch {}
  }
  getDb().prepare("DELETE FROM remixes WHERE id = ?").run(r.id);
  await fs.rm(remixDir(r.id), { recursive: true, force: true });
  publish("remix.deleted", { id: r.id });
}

// Turns ready remixes into products and puts them in one automation batch.
export async function approveRemixes(ids) {
  const list = [...new Set((ids || []).map(Number))].map(row);
  if (!list.length) throw new AppError("Remix seçilmedi.", 422);
  const notReady = list.find((r) => r.status !== "ready");
  if (notReady) throw new AppError(`Remix #${notReady.id} henüz hazır değil.`, 409);

  const codes = [];
  for (const r of list) {
    const code = generateCode();
    await ensureProductDirs(code);
    const artworks = [];
    let orientation = r.orientation;
    for (const piece of pieces(r.id)) {
      const relative = path.join("source", `${piece.position}.png`);
      const target = productPath(code, relative);
      await fs.copyFile(path.join(remixDir(r.id), piece.file), target);
      const info = readImageInfo(await fs.readFile(target));
      if (piece.position === 1) orientation = orientationOf(info.width, info.height);
      await makeThumb(target, productPath(code, "thumbs", `art-${piece.position}.jpg`), 720);
      artworks.push({ sourceFile: relative, width: info.width, height: info.height });
    }
    createProduct({
      code,
      setSize: r.set_size,
      orientation,
      artworks,
      origin: { type: "remix", remixId: r.id, sourceId: r.source_id, sourceTitle: r.source_title || null, sourceBestSeller: Boolean(r.source_best_seller) }
    });
    getDb().prepare("UPDATE remixes SET status = 'approved', product_code = ?, updated_at = ? WHERE id = ?").run(code, now(), r.id);
    emit(r.id);
    codes.push(code);
  }
  const batchId = batchFromSelection(codes, { source: "remix" });
  return { batchId, codes };
}

// ── Files ───────────────────────────────────────────────────────────────────

function pieceFile(id, position) {
  const piece = pieces(id).find((p) => p.position === Number(position));
  if (!piece?.file) throw new AppError("Görsel henüz üretilmedi.", 404);
  return path.join(remixDir(id), piece.file);
}

export function remixFile(id, position) {
  row(id);
  return pieceFile(id, position);
}

export async function remixThumb(id, position) {
  row(id);
  return ensureThumb(pieceFile(id, position), path.join(remixDir(id), `thumb-${Number(position)}.jpg`), 720);
}

// ── Job ─────────────────────────────────────────────────────────────────────

async function runRemix(ctx) {
  const id = Number(ctx.payload.remixId);
  const r = row(id);
  const settings = remixSettings();
  const options = parseJson(r.options_json, {});
  const source = getSource(r.source_id);
  const dir = remixDir(id);
  await fs.mkdir(dir, { recursive: true });
  setStatus(id, "generating", { jobId: ctx.job.id });

  const all = pieces(id);
  const todo = all.filter((p) => p.status !== "done");
  let cost = 0;
  let failure = null;

  for (let i = 0; i < todo.length; i++) {
    const piece = todo[i];
    ctx.throwIfCancelled();
    ctx.progress(i / todo.length, `Parça ${piece.position}/${all.length} üretiliyor · ${settings.model}`);
    setPiece(id, piece.position, { status: "generating", error: null, attempts: piece.attempts + 1 });
    emit(id);
    try {
      const sourceFile = source.files[piece.position - 1];
      if (!sourceFile) throw new Error("Kaynak görsel eksik.");
      const reference = await prepareReference(sourceFile, path.join(dir, `ref-${piece.position}.png`));
      // Finished earlier pieces ride along so a set comes out matching.
      const siblings = pieces(id)
        .filter((p) => p.position < piece.position && p.status === "done" && p.file)
        .map((p) => path.join(dir, p.file));
      const result = await generateImage({
        model: settings.model,
        quality: settings.quality,
        size: outputSize(await imageSize(reference), settings.size),
        prompt: buildPrompt({ settings, variation: options.variation, orientation: r.orientation, setSize: r.set_size, position: piece.position, note: options.note }),
        files: [reference, ...siblings],
        signal: ctx.signal
      });
      const file = `${piece.position}.png`;
      await fs.writeFile(path.join(dir, file), result.bytes);
      const info = readImageInfo(result.bytes);
      setPiece(id, piece.position, { status: "done", file, width: info.width, height: info.height, error: null });
      cost += result.costUsd || 0;
      emit(id);
    } catch (error) {
      setPiece(id, piece.position, { status: ctx.signal.aborted ? "pending" : "failed", error: ctx.signal.aborted ? null : error.message });
      failure = error;
      break; // later pieces of a set depend on the earlier ones
    }
  }

  if (cost) getDb().prepare("UPDATE remixes SET cost_usd = cost_usd + ? WHERE id = ?").run(cost, id);
  if (failure) {
    setStatus(id, "failed", { error: failure.message });
    throw failure;
  }
  setStatus(id, "ready");
  ctx.progress(1, `${all.length} görsel hazır`);
  return { remixId: id, pieces: all.length, costUsd: cost };
}

export function registerRemixJob() {
  registerJobHandler(REMIX_JOB, { lane: "ai", run: runRemix });

  // A job cancelled while still queued never reaches the handler.
  subscribe(({ type, data: job }) => {
    if (type !== "job" || job.kind !== REMIX_JOB || job.status !== "cancelled") return;
    const r = getDb().prepare("SELECT id, status, job_id FROM remixes WHERE id = ?").get(Number(job.subjectId));
    if (r && r.job_id === job.id && r.status === "queued") setStatus(r.id, "failed", { error: "İptal edildi." });
  });
}

// Jobs cut off by a restart are marked failed by the queue; mirror that here.
export function recoverInterruptedRemixes() {
  const db = getDb();
  db.prepare("UPDATE remix_pieces SET status = 'pending' WHERE status = 'generating'").run();
  db.prepare("UPDATE remixes SET status = 'failed', error = 'Sunucu yeniden başladığı için yarıda kaldı.' WHERE status = 'generating'").run();
}

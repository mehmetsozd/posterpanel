// Automation batches: the products of one "full automation" run.
//
// Flow (the server-side version of poster-otomasyon's Full Automation):
//   1. products are created (upload / approved remixes / hand-picked) → batch
//   2. the operator walks the wizard: mockups (+ video style) per product
//   3. startBatch() switches autopilot on for every product; the stage engine
//      then runs upscale → export → mockups → video → content → audit → drive
//      for each of them, one Photoshop job at a time.
// Nothing runs while the wizard is open: Photoshop steals focus on every job.

import crypto from "node:crypto";
import { getDb } from "../../db/database.js";
import { AppError } from "../../core/errors.js";
import { publish } from "../../core/events.js";
import { getProduct, listBatchProducts, setBatch, updateProduct } from "./products.js";
import { advanceAutopilot } from "./stages.js";
import { PIPELINE, finished } from "./rules.js";

const ID_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

export function createBatch({ source = "upload", label = "" } = {}) {
  const id = [...crypto.randomBytes(8)].map((b) => ID_ALPHABET[b % ID_ALPHABET.length]).join("");
  getDb().prepare("INSERT INTO batches (id, label, source) VALUES (?, ?, ?)").run(id, String(label).slice(0, 80), source);
  return id;
}

function batchRow(id) {
  const row = getDb().prepare("SELECT * FROM batches WHERE id = ?").get(id);
  if (!row) throw new AppError("Parti bulunamadı.", 404);
  return row;
}

// One word per product for the board: what is it doing / waiting for?
export function productState(product) {
  if (product.archivedAt) return "archived";
  const stages = PIPELINE.map((stage) => product.stages[stage]);
  if (finished(product.stages.drive)) return "sent";
  if (stages.some((s) => s.status === "failed")) return "failed";
  if (stages.some((s) => s.status === "running" || s.status === "queued")) return "running";
  if (!product.mockups.length || product.needsVideoStyle) return "setup";
  return product.autopilot ? "running" : "waiting";
}

function summarize(products) {
  const summary = { total: products.length, setup: 0, waiting: 0, running: 0, failed: 0, sent: 0, archived: 0, progress: 0 };
  let done = 0;
  for (const product of products) {
    summary[productState(product)] += 1;
    done += PIPELINE.filter((stage) => finished(product.stages[stage])).length;
  }
  summary.progress = products.length ? done / (products.length * PIPELINE.length) : 0;
  return summary;
}

function toDto(row, products) {
  return {
    id: row.id,
    label: row.label,
    source: row.source,
    startedAt: row.started_at,
    createdAt: row.created_at,
    summary: summarize(products),
    thumbs: products.slice(0, 6).map((p) => p.artworks[0]?.thumbUrl).filter(Boolean)
  };
}

export function getBatch(id) {
  const row = batchRow(id);
  const products = listBatchProducts(id);
  return { batch: toDto(row, products), products: products.map((p) => ({ ...p, state: productState(p) })) };
}

export function listBatches({ limit = 12 } = {}) {
  const rows = getDb().prepare("SELECT * FROM batches ORDER BY created_at DESC LIMIT ?").all(Math.min(Math.max(Number(limit) || 12, 1), 50));
  return rows.map((row) => toDto(row, listBatchProducts(row.id))).filter((b) => b.summary.total > 0);
}

// Moves existing products into a new batch (e.g. picked on the products page).
export function batchFromSelection(codes, { source = "selection", label = "" } = {}) {
  const unique = [...new Set((codes || []).map(String))];
  if (!unique.length) throw new AppError("Ürün seçilmedi.", 422);
  for (const code of unique) {
    const product = getProduct(code);
    if (product.archivedAt) throw new AppError(`${code} arşivde.`, 409);
  }
  const id = createBatch({ source, label });
  for (const code of unique) setBatch(code, id);
  publish("batch", { id });
  return id;
}

// Switches autopilot on for every product that is ready to go. Products still
// missing a mockup selection are reported back, not started.
export function startBatch(id) {
  batchRow(id);
  const started = [];
  const skipped = [];
  for (const product of listBatchProducts(id)) {
    const state = productState(product);
    if (state === "sent" || state === "archived") continue;
    if (!product.mockups.length || product.needsVideoStyle) {
      skipped.push({ code: product.code, reason: product.mockups.length ? "Video stili seçilmedi." : "Mockup seçilmedi." });
      continue;
    }
    updateProduct(product.code, { autopilot: true });
    advanceAutopilot(product.code);
    started.push(product.code);
  }
  if (started.length) getDb().prepare("UPDATE batches SET started_at = COALESCE(started_at, ?) WHERE id = ?").run(new Date().toISOString(), id);
  publish("batch", { id });
  return { started, skipped, ...getBatch(id) };
}

export function pauseBatch(id) {
  batchRow(id);
  for (const product of listBatchProducts(id)) if (product.autopilot) updateProduct(product.code, { autopilot: false });
  publish("batch", { id });
  return getBatch(id);
}

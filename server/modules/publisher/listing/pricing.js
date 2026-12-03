// Variation pricing: sizes × frames, one price table per product kind
// (manifest priceKey: "1" single, "2"/"3" sets, "square"). A null price
// means that combination is not offered. Defaults = the operator's existing
// table from poster-otomasyon.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AppError } from "../../../core/errors.js";
import { getSetting, setSetting } from "../../../core/settings.js";

export const PRICE_KEYS = ["1", "2", "3", "square"];
// poster-otomasyon also has a 6-piece table; recognised on import, not used here.
const LEGACY_KEYS = [...PRICE_KEYS, "6"];
const DEFAULTS_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "pricing-defaults.json");

function defaults() {
  return JSON.parse(fs.readFileSync(DEFAULTS_FILE, "utf8"));
}

function cleanList(list, label) {
  const values = (Array.isArray(list) ? list : String(list || "").split("\n")).map((v) => String(v).trim()).filter(Boolean);
  const unique = [...new Set(values)];
  if (!unique.length) throw new AppError(`${label} listesi boş olamaz.`, 422);
  if (unique.some((v) => v.includes("|"))) throw new AppError(`${label} değerlerinde "|" kullanılamaz.`, 422);
  return unique;
}

function cleanPrice(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Math.round(Number(value) * 100) / 100;
  if (!Number.isFinite(n) || n <= 0) throw new AppError(`Geçersiz fiyat: ${value}`, 422);
  return n;
}

// Re-keys every table to the current size/frame lists; unknown cells → null.
function normalize({ sizes, frames, tables, labels }) {
  const out = {};
  for (const key of PRICE_KEYS) {
    out[key] = {};
    for (const size of sizes) {
      out[key][size] = {};
      for (const frame of frames) out[key][size][frame] = cleanPrice(tables?.[key]?.[size]?.[frame]);
    }
  }
  return {
    sizes,
    frames,
    tables: out,
    labels: { size: String(labels?.size || "Size").trim().slice(0, 45), frame: String(labels?.frame || "Frame").trim().slice(0, 45) }
  };
}

export function summarize(pricing) {
  const summary = {};
  for (const key of PRICE_KEYS) {
    const prices = pricing.sizes.flatMap((s) => pricing.frames.map((f) => pricing.tables[key][s][f])).filter((p) => p != null);
    summary[key] = { enabled: prices.length, min: prices.length ? Math.min(...prices) : null, max: prices.length ? Math.max(...prices) : null };
  }
  return summary;
}

export function getPricing() {
  const stored = getSetting("listing.pricing");
  const pricing = normalize(stored || defaults());
  return { ...pricing, summary: summarize(pricing), custom: Boolean(stored), savedAt: stored?.savedAt || null };
}

export function savePricing(input) {
  const pricing = normalize({
    sizes: cleanList(input.sizes, "Boyut"),
    frames: cleanList(input.frames, "Çerçeve"),
    tables: input.tables || getPricing().tables,
    labels: input.labels
  });
  setSetting("listing.pricing", { ...pricing, savedAt: new Date().toISOString() });
  return getPricing();
}

export function resetPricing() {
  setSetting("listing.pricing", null);
  return getPricing();
}

// Accepts the poster-otomasyon .env format: ETSY_PRICE_TABLE JSON plus
// pipe-separated size and frame lists.
export function importLegacy({ priceTable, sizes, frames }) {
  let tables;
  try {
    tables = typeof priceTable === "string" ? JSON.parse(priceTable) : priceTable;
  } catch (error) {
    throw new AppError(`Fiyat tablosu JSON okunamadı: ${error.message}`, 422);
  }
  if (!tables || typeof tables !== "object") throw new AppError("Fiyat tablosu boş.", 422);
  // Legacy flat format (size → frame → price) means the single-print table.
  const nested = Object.keys(tables).every((k) => LEGACY_KEYS.includes(k));
  return savePricing({
    sizes: String(sizes || "").split("|"),
    frames: String(frames || "").split("|"),
    tables: nested ? tables : { 1: tables },
    labels: getPricing().labels
  });
}

// Used by the publish flow.
export function priceTableFor(priceKey) {
  const pricing = getPricing();
  const table = pricing.tables[priceKey];
  if (!table) throw new AppError(`Fiyat tablosu yok: ${priceKey}`, 422);
  const enabled = pricing.summary[priceKey].enabled;
  if (!enabled) throw new AppError(`"${priceKey}" fiyat tablosunda hiç fiyat yok. Ayarlar › Fiyatlar'dan doldur.`, 422);
  return { sizes: pricing.sizes, frames: pricing.frames, table, labels: pricing.labels, min: pricing.summary[priceKey].min };
}

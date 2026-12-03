// Listing attributes (orientation, number of pieces, aspect ratio). Property
// and value ids are looked up by name from the chosen category's taxonomy
// instead of being hard-coded, so they stay right if the category changes.
// Attributes are best-effort: a miss becomes a warning, never a failed publish.

import { etsy } from "./client.js";

const CACHE_MS = 60 * 60_000;
const cache = new Map();

async function taxonomyProperties(taxonomyId) {
  const hit = cache.get(taxonomyId);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.properties;
  const data = await etsy.get(`/seller-taxonomy/nodes/${taxonomyId}/properties`);
  const properties = data?.results || [];
  cache.set(taxonomyId, { at: Date.now(), properties });
  return properties;
}

const norm = (s) => String(s || "").toLowerCase().replace(/\s+/g, "");

function findProperty(properties, pattern) {
  return properties.find((p) => pattern.test(p.name || "") || pattern.test(p.display_name || ""));
}

// "3:2" and "2:3" are the same Etsy value; A-series sizes have no ratio value.
function ratioName(key) {
  const m = String(key).match(/^(\d+):(\d+)$/);
  if (!m) return null;
  const [a, b] = [Number(m[1]), Number(m[2])].sort((x, y) => x - y);
  return `${a}:${b}`;
}

function piecesValue(values, setSize) {
  const exact = values.find((v) => norm(v.name) === String(setSize));
  if (exact) return exact;
  // e.g. "5+" covers a 6-piece set
  return values
    .map((v) => ({ v, m: String(v.name).match(/^(\d+)\s*\+$/) }))
    .filter(({ m }) => m && Number(m[1]) <= setSize)
    .sort((a, b) => Number(b.m[1]) - Number(a.m[1]))[0]?.v;
}

export function planAttributes(properties, manifest) {
  const plan = [];
  const missing = [];
  const orientation = manifest.product?.orientation || "vertical";
  const setSize = Number(manifest.product?.setSize || 1);

  const orientationProp = findProperty(properties, /orientation/i);
  const orientationValue = orientationProp?.possible_values?.find((v) => norm(v.name) === orientation);
  if (orientationValue) plan.push({ label: "Orientation", property: orientationProp, values: [orientationValue] });
  else missing.push("Orientation");

  const piecesProp = findProperty(properties, /pieces/i);
  const pieces = piecesProp && piecesValue(piecesProp.possible_values || [], setSize);
  if (pieces) plan.push({ label: "Number of pieces", property: piecesProp, values: [pieces] });
  else missing.push("Number of pieces");

  const ratioProp = findProperty(properties, /aspect\s*ratio/i);
  if (ratioProp) {
    const wanted = new Set((manifest.print || []).map((p) => ratioName(p.ratio)).filter(Boolean));
    let values = (ratioProp.possible_values || []).filter((v) => wanted.has(norm(v.name).replace(/[x×]/g, ":")));
    if (!ratioProp.is_multivalued) values = values.slice(0, 1);
    if (values.length) plan.push({ label: "Aspect ratio", property: ratioProp, values });
    else missing.push("Aspect ratio");
  } else missing.push("Aspect ratio");

  return { plan, missing };
}

export async function applyAttributes({ shopId, listingId, taxonomyId, manifest }) {
  const warnings = [];
  let properties;
  try {
    properties = await taxonomyProperties(taxonomyId);
  } catch (error) {
    return { applied: [], warnings: [`Kategori özellikleri okunamadı: ${error.message}`] };
  }
  const { plan, missing } = planAttributes(properties, manifest);
  for (const label of missing) warnings.push(`"${label}" özelliği bu kategoride eşleşmedi, atlandı.`);

  const applied = [];
  for (const item of plan) {
    try {
      await etsy.put(`/shops/${shopId}/listings/${listingId}/properties/${item.property.property_id}`, {
        value_ids: item.values.map((v) => v.value_id),
        values: item.values.map((v) => v.name)
      });
      applied.push(`${item.label}: ${item.values.map((v) => v.name).join(", ")}`);
    } catch (error) {
      warnings.push(`"${item.label}" ayarlanamadı: ${error.message}`);
    }
  }
  return { applied, warnings };
}

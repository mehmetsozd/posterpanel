// Shop-level listing defaults chosen in the panel (shipping profile, return
// policy, processing profile, category, default section) and the shop's
// sections. Section names are shared with the studio through Drive
// (_shop/shop-meta.json) so the Mac can offer them without contacting Etsy.

import { AppError } from "../../../core/errors.js";
import { getSetting, setSetting } from "../../../core/settings.js";
import { SHOP_FOLDER, driveClient, driveStatus, ensureFolder, findChild, rootFolderId, uploadJson } from "../../shared/googleDrive.js";
import { etsy } from "./client.js";
import { requireShopId } from "./oauth.js";

export const DEFAULT_TAXONOMY_ID = 1029; // Home & Living › Home Décor › Wall Décor › Wall Hangings

export async function listShippingProfiles() {
  const data = await etsy.get(`/shops/${requireShopId()}/shipping-profiles`);
  return (data?.results || []).map((p) => ({
    id: p.shipping_profile_id,
    title: p.title,
    originCountry: p.origin_country_iso || null,
    type: p.profile_type || null
  }));
}

export async function listReturnPolicies() {
  const data = await etsy.get(`/shops/${requireShopId()}/policies/return`);
  return (data?.results || []).map((p) => ({
    id: p.return_policy_id,
    acceptsReturns: Boolean(p.accepts_returns),
    acceptsExchanges: Boolean(p.accepts_exchanges),
    deadlineDays: p.return_deadline ?? null
  }));
}

// Processing profiles ("readiness states") — required for physical listings
// since Etsy's 2025 shipping migration.
export async function listReadinessStates() {
  const data = await etsy.get(`/shops/${requireShopId()}/readiness-state-definitions`);
  return (data?.results || [])
    .filter((s) => s.is_deleted !== true)
    .map((s) => ({
      id: s.readiness_state_id,
      state: s.readiness_state || null,
      min: s.min_processing_time ?? null,
      max: s.max_processing_time ?? null,
      unit: s.processing_time_unit || null
    }));
}

export async function listSections() {
  const data = await etsy.get(`/shops/${requireShopId()}/sections`);
  return (data?.results || [])
    .map((s) => ({ id: s.shop_section_id, name: s.title, rank: s.rank ?? 0, activeListings: s.active_listing_count ?? 0 }))
    .sort((a, b) => a.rank - b.rank);
}

export async function createSection(title) {
  const name = String(title || "").trim();
  if (!name) throw new AppError("Bölüm adı boş olamaz.", 422);
  if (name.length > 24) throw new AppError("Etsy bölüm adları en fazla 24 karakter olabilir.", 422);
  await etsy.postForm(`/shops/${requireShopId()}/sections`, { title: name });
  const sections = await listSections();
  await shareShopMeta(sections).catch(() => {});
  return sections;
}

export async function describeTaxonomy(taxonomyId) {
  const id = Number(taxonomyId);
  if (!Number.isInteger(id) || id <= 0) throw new AppError("Geçersiz kategori ID'si.", 422);
  const data = await etsy.get(`/seller-taxonomy/nodes/${id}/properties`);
  const properties = (data?.results || []).map((p) => p.display_name || p.name);
  return { id, propertyCount: properties.length, properties: properties.slice(0, 12) };
}

export async function loadShopOptions() {
  const [shipping, returns, readiness, sections] = await Promise.all([
    listShippingProfiles(),
    listReturnPolicies(),
    listReadinessStates(),
    listSections()
  ]);
  return { shipping, returns, readiness, sections };
}

export function getShopConfig() {
  return { taxonomyId: DEFAULT_TAXONOMY_ID, ...(getSetting("etsy.config") || {}) };
}

// Validates every id against what Etsy currently returns before saving.
export async function saveShopConfig(input) {
  const options = await loadShopOptions();
  const pick = (key) => (input[key] === "" || input[key] == null ? null : Number(input[key]));
  const config = {
    shippingProfileId: pick("shippingProfileId"),
    returnPolicyId: pick("returnPolicyId"),
    readinessStateId: pick("readinessStateId"),
    defaultSectionId: pick("defaultSectionId"),
    taxonomyId: pick("taxonomyId") || DEFAULT_TAXONOMY_ID
  };
  const check = (id, list, label) => {
    if (id != null && !list.some((o) => o.id === id)) throw new AppError(`${label} bu mağazada bulunamadı (#${id}).`, 422);
  };
  check(config.shippingProfileId, options.shipping, "Kargo profili");
  check(config.returnPolicyId, options.returns, "İade politikası");
  check(config.readinessStateId, options.readiness, "Hazırlık profili");
  check(config.defaultSectionId, options.sections, "Bölüm");
  await describeTaxonomy(config.taxonomyId);
  setSetting("etsy.config", { ...config, savedAt: new Date().toISOString() });
  return getShopConfig();
}

export function configIssues(config = getShopConfig()) {
  const issues = [];
  if (!config.shippingProfileId) issues.push("Kargo profili seçilmedi.");
  if (!config.returnPolicyId) issues.push("İade politikası seçilmedi.");
  if (!config.readinessStateId) issues.push("Hazırlık (processing) profili seçilmedi.");
  return issues;
}

// Only section ids/names cross to the Mac — nothing else about the shop.
export async function shareShopMeta(sections) {
  if (!driveStatus().configured) throw new AppError("Drive bağlı değil; bölümler Stüdyo ile paylaşılamadı.", 409);
  const list = sections || (await listSections());
  const drive = driveClient();
  const shopFolderId = await ensureFolder(drive, rootFolderId(), SHOP_FOLDER);
  const existing = await findChild(drive, shopFolderId, "shop-meta.json");
  const payload = { schema: 1, sections: list.map((s) => ({ id: s.id, name: s.name })), updatedAt: new Date().toISOString() };
  await uploadJson(drive, shopFolderId, "shop-meta.json", payload, existing?.id);
  setSetting("etsy.sharedMetaAt", payload.updatedAt);
  return payload;
}

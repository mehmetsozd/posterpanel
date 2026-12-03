// Publishes one catalog product to Etsy:
//   Drive listing/ files → checksum + trace audit → createDraftListing →
//   attributes → images (mockups, then the fixed images) → video →
//   inventory (price table, SKU = product code) → optionally activate →
//   publish.json on Drive.
// Whether the listing stays a draft or goes live is a shop setting
// (Etsy Config › Yayın); a failed activation leaves a finished draft.
//
// If anything fails after the draft exists, the draft is deleted again so a
// retry starts clean and the shop never collects half-built listings. A draft
// cut off by a restart is remembered (publish.pending) and deleted on retry.

import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { dataDir } from "../../../config/paths.js";
import { getDb, parseJson } from "../../../db/database.js";
import { AppError } from "../../../core/errors.js";
import { publish } from "../../../core/events.js";
import { getSetting, setSetting } from "../../../core/settings.js";
import { registerJobHandler, enqueueJob, listJobs } from "../../../core/jobQueue.js";
import { auditFile } from "../../../core/traceScrub.js";
import { FOLDER_MIME_TYPE, downloadFile, driveClient, driveStatus, findChild, listChildren, uploadJson } from "../../shared/googleDrive.js";
import { EtsyApiError, getAppCredentials, getTokens, etsy } from "../etsy/client.js";
import { getShop } from "../etsy/oauth.js";
import { configIssues, getShopConfig, listSections } from "../etsy/shop.js";
import { composeDescription } from "../etsy/description.js";
import { applyAttributes } from "../etsy/attributes.js";
import { getCatalogRow } from "../catalog.js";
import { getPricing, priceTableFor } from "../listing/pricing.js";
import { getListingDetails } from "../listing/details.js";
import { listStaticImages, staticImagePath } from "../listing/staticImages.js";
import { MAX_PRODUCTS_ALL_PROPERTIES, buildInventory } from "./inventory.js";
import { getPublishOptions } from "./options.js";

export const PUBLISH_JOB = "etsy.publish";
export const PUBLISH_SCHEMA = 1;
const MAX_IMAGES = 20;
const MAX_VIDEOS = 2;
const MAX_TAGS = 13;
const cacheRoot = path.join(dataDir, "cache", "publish");

// Shop-level blockers, shared by the page banner and the job itself.
export function publishReadiness() {
  const issues = [];
  const app = getAppCredentials();
  if (!app.keystring || !app.sharedSecret) issues.push({ text: "Etsy uygulama anahtarları girilmedi.", to: "/etsy" });
  else if (!getTokens()?.refreshToken || !getShop()?.shopId) issues.push({ text: "Etsy mağazası bağlanmadı.", to: "/etsy" });
  else for (const text of configIssues()) issues.push({ text, to: "/etsy" });
  if (!driveStatus().configured) issues.push({ text: "Google Drive bağlı değil ya da kök klasör seçilmedi.", to: "/sistem" });

  const { summary } = getPricing();
  const emptyTables = Object.entries(summary).filter(([, s]) => !s.enabled).map(([key]) => key);
  return { ready: issues.length === 0, issues, emptyTables, staticImages: listStaticImages().length };
}

function activeJobFor(code) {
  return listJobs({ status: "queued,running", subjectType: "catalog", subjectId: code, limit: 5 }).find((j) => j.kind === PUBLISH_JOB);
}

export function enqueuePublish(code, { force = false } = {}) {
  const row = getCatalogRow(code);
  const readiness = publishReadiness();
  if (!readiness.ready) throw new AppError(readiness.issues[0].text, 409);
  if (activeJobFor(row.code)) throw new AppError(`${row.code} zaten sırada.`, 409);
  const existing = parseJson(row.publish_json);
  if (existing?.listingId && !force) {
    throw new AppError(`${row.code} zaten Etsy'de (#${existing.listingId}). Yeni taslak için "Yeniden oluştur" kullan.`, 409);
  }
  return enqueueJob({
    kind: PUBLISH_JOB,
    title: `Etsy'ye gönder · ${row.code}`,
    subjectType: "catalog",
    subjectId: row.code,
    payload: { code: row.code, force: Boolean(force) }
  });
}

// Queues every given product that is not already on Etsy or in the queue.
export function enqueueBulk(codes) {
  const jobs = [];
  const skipped = [];
  for (const code of [...new Set((codes || []).map((c) => String(c).toUpperCase()))]) {
    try {
      jobs.push(enqueuePublish(code));
    } catch (error) {
      skipped.push({ code, reason: error.message });
    }
  }
  return { jobs, skipped };
}

function checkContent(manifest) {
  const listing = manifest.listing || {};
  const title = String(listing.title || "").trim();
  if (!title) throw new AppError("Başlık boş — Mac'te içeriği yazıp ürünü yeniden Drive'a gönder.", 422);
  if (title.length > 140) throw new AppError(`Başlık ${title.length} karakter; Etsy en fazla 140 kabul ediyor.`, 422);
  if (!String(listing.description || "").trim()) throw new AppError("Açıklama boş — Mac'te içeriği tamamla.", 422);
  const tags = (listing.tags || []).map((t) => String(t).trim()).filter(Boolean);
  if (tags.length > MAX_TAGS) throw new AppError(`${tags.length} tag var; Etsy en fazla ${MAX_TAGS} kabul ediyor.`, 422);
  const longTag = tags.find((t) => t.length > 20);
  if (longTag) throw new AppError(`Tag 20 karakteri geçiyor: "${longTag}"`, 422);
  if (!manifest.media?.images?.length) throw new AppError("Üründe listing görseli yok.", 422);
  return { title, tags, description: listing.description, altText: String(listing.altText || "").trim().slice(0, 500) };
}

async function sha256(file) {
  return crypto.createHash("sha256").update(await fs.readFile(file)).digest("hex");
}

// Downloads exactly the files the manifest lists (never print/), then checks
// each against its manifest checksum and runs the trace audit again.
async function fetchListingFiles(ctx, row, manifest, dir) {
  const drive = driveClient();
  const folder = await findChild(drive, row.folder_id, "listing", FOLDER_MIME_TYPE);
  if (!folder) throw new AppError("Drive'da listing/ klasörü yok.", 404);
  const byName = new Map((await listChildren(drive, folder.id)).map((f) => [f.name, f]));
  const videoEntries = (manifest.media.videos?.length ? manifest.media.videos : [manifest.media.video].filter(Boolean)).slice(0, MAX_VIDEOS);
  const entries = [...manifest.media.images, ...videoEntries];

  const out = [];
  for (let i = 0; i < entries.length; i++) {
    ctx.throwIfCancelled();
    const entry = entries[i];
    const name = path.posix.basename(entry.file);
    ctx.progress(0.02 + 0.23 * (i / entries.length), `Drive'dan indiriliyor ${i + 1}/${entries.length}`);
    const remote = byName.get(name);
    if (!remote) throw new AppError(`Drive'da eksik dosya: ${entry.file}`, 404);
    const local = await downloadFile(drive, remote.id, path.join(dir, name));
    if (entry.sha256 && (await sha256(local)) !== entry.sha256) {
      throw new AppError(`${entry.file} manifest ile uyuşmuyor (yarım yükleme?). Mac'ten yeniden gönder.`, 422);
    }
    const audit = await auditFile(local);
    if (!audit.ok) throw new AppError(`${entry.file} denetimden geçmedi: ${audit.findings.map((f) => f.issue).join(", ")}`, 422);
    out.push({ ...entry, local });
  }
  const videoFiles = new Set(videoEntries.map((v) => v.file));
  return { images: out.filter((f) => !videoFiles.has(f.file)), videos: out.filter((f) => videoFiles.has(f.file)) };
}

async function staticFiles() {
  const out = [];
  for (const img of listStaticImages()) {
    const local = staticImagePath(img.id);
    const audit = await auditFile(local);
    if (!audit.ok) throw new AppError(`Sabit görsel denetimden geçmedi: ${audit.findings.map((f) => f.issue).join(", ")}`, 422);
    out.push({ local, name: `extra-${out.length + 1}${path.extname(local)}` });
  }
  return out;
}

async function resolveSection(sectionName, config, warnings) {
  const wanted = String(sectionName || "").trim().toLowerCase();
  if (wanted) {
    const match = (await listSections()).find((s) => s.name.trim().toLowerCase() === wanted);
    if (match) return match.id;
    warnings.push(`"${sectionName}" bölümü mağazada yok; varsayılan bölüm kullanıldı.`);
  }
  return config.defaultSectionId || null;
}

async function uploadImage(shopId, listingId, file, name, rank, altText) {
  const form = new FormData();
  const type = name.endsWith(".png") ? "image/png" : "image/jpeg";
  form.append("image", new Blob([await fs.readFile(file)], { type }), name);
  form.append("rank", String(rank));
  form.append("overwrite", "true");
  if (altText) form.append("alt_text", altText);
  await etsy.postMultipart(`/shops/${shopId}/listings/${listingId}/images`, form);
}

async function uploadVideo(shopId, listingId, file) {
  const form = new FormData();
  form.append("video", new Blob([await fs.readFile(file)], { type: "video/mp4" }), "video.mp4");
  form.append("name", "video.mp4");
  await etsy.postMultipart(`/shops/${shopId}/listings/${listingId}/videos`, form);
}

function setPending(code, listingId) {
  const pending = { ...(getSetting("publish.pending") || {}) };
  if (listingId) pending[code] = listingId;
  else delete pending[code];
  setSetting("publish.pending", pending);
}

function recordPublish(code, record, file) {
  getDb()
    .prepare("UPDATE catalog SET publish_json = ?, publish_file_id = ?, publish_modified = ? WHERE code = ?")
    .run(JSON.stringify(record), file?.id || null, file?.modifiedTime || null, code);
  publish("catalog", { code });
}

async function writePublishRecord(row, record, warnings) {
  try {
    const drive = driveClient();
    const existing = await findChild(drive, row.folder_id, "publish.json");
    return await uploadJson(drive, row.folder_id, "publish.json", record, existing?.id);
  } catch (error) {
    // The listing exists; losing the Drive copy only affects the Mac's view.
    warnings.push(`publish.json Drive'a yazılamadı: ${error.message}`);
    return null;
  }
}

// Multi-set listings get the third "Style" variation. If Etsy refuses it (the
// three-variation feature not enabled for the shop) or the product count would
// pass Etsy's cap, the listing is still created with size × frame only.
async function putInventory({ listingId, code, pricing, config, details, manifest, warnings }) {
  const base = { sku: code, pricing, readinessStateId: config.readinessStateId, quantity: details.quantity };
  if (manifest.product?.styleVariation) {
    const styled = buildInventory({ ...base, style: { label: details.styleLabel, values: details.styles } });
    if (styled.summary.products > MAX_PRODUCTS_ALL_PROPERTIES) {
      warnings.push(`Style eklenmedi: ${styled.summary.products} varyasyon Etsy'nin ${MAX_PRODUCTS_ALL_PROPERTIES} sınırını aşıyor.`);
    } else {
      try {
        await etsy.put(`/listings/${listingId}/inventory`, styled.body, styled.query);
        return styled;
      } catch (error) {
        if (!(error instanceof EtsyApiError) || ![400, 409].includes(error.etsyStatus) || !/variation/i.test(error.message)) throw error;
        warnings.push(`Style varyasyonu Etsy tarafından kabul edilmedi, boyut × çerçeve ile oluşturuldu: ${error.message}`);
      }
    }
  }
  const inventory = buildInventory(base);
  await etsy.put(`/listings/${listingId}/inventory`, inventory.body);
  return inventory;
}

async function runPublish(ctx) {
  const row = getCatalogRow(ctx.payload.code);
  const code = row.code;
  const manifest = parseJson(row.manifest_json, {});
  const existing = parseJson(row.publish_json);
  if (existing?.listingId && !ctx.payload.force) throw new AppError(`${code} zaten Etsy'de (#${existing.listingId}).`, 409);

  const readiness = publishReadiness();
  if (!readiness.ready) throw new AppError(readiness.issues[0].text, 409);
  const content = checkContent(manifest);
  const priceKey = manifest.product?.priceKey || "1";
  const pricing = priceTableFor(priceKey);
  const config = getShopConfig();
  const details = getListingDetails();
  const shopId = getShop().shopId;
  const warnings = [];

  const dir = path.join(cacheRoot, code);
  await fs.rm(dir, { recursive: true, force: true });
  await fs.mkdir(dir, { recursive: true });
  let listingId = null;
  const pending = getSetting("publish.pending") || {};
  if (pending[code]) {
    ctx.progress(0.01, "Yarım kalan önceki taslak siliniyor");
    await etsy.del(`/listings/${pending[code]}`).catch(() => {});
    setPending(code, null);
  }
  try {
    const media = await fetchListingFiles(ctx, row, manifest, dir);
    const statics = await staticFiles();
    const sectionId = await resolveSection(manifest.listing?.sectionName, config, warnings);
    ctx.throwIfCancelled();

    ctx.progress(0.28, "Etsy taslağı oluşturuluyor");
    const created = await etsy.post(`/shops/${shopId}/listings`, {
      quantity: details.quantity,
      title: content.title,
      description: composeDescription(content.description),
      price: pricing.min,
      who_made: "i_did",
      when_made: "made_to_order",
      taxonomy_id: config.taxonomyId,
      type: "physical",
      is_supply: false,
      is_personalizable: false,
      shipping_profile_id: config.shippingProfileId,
      return_policy_id: config.returnPolicyId,
      readiness_state_id: config.readinessStateId,
      materials: details.materials,
      tags: content.tags,
      ...(sectionId ? { shop_section_id: sectionId } : {})
    });
    listingId = created?.listing_id;
    if (!listingId) throw new AppError("Etsy taslak yanıtında listing_id yok.", 502);
    setPending(code, listingId);

    ctx.progress(0.33, "Özellikler ayarlanıyor");
    const attributes = await applyAttributes({ shopId, listingId, taxonomyId: config.taxonomyId, manifest });
    warnings.push(...attributes.warnings);

    const mockups = media.images.slice(0, MAX_IMAGES - statics.length);
    if (mockups.length < media.images.length) {
      warnings.push(`Etsy 20 görsel sınırı: son ${media.images.length - mockups.length} mockup eklenmedi.`);
    }
    const uploads = [
      ...mockups.map((m) => ({ local: m.local, name: path.basename(m.local), alt: content.altText })),
      ...statics.map((s) => ({ local: s.local, name: s.name, alt: "" }))
    ];
    for (let i = 0; i < uploads.length; i++) {
      ctx.throwIfCancelled();
      ctx.progress(0.36 + 0.44 * (i / uploads.length), `Görsel yükleniyor ${i + 1}/${uploads.length}`);
      await uploadImage(shopId, listingId, uploads[i].local, uploads[i].name, i + 1, uploads[i].alt);
    }

    let videosUploaded = 0;
    for (let i = 0; i < media.videos.length; i++) {
      ctx.progress(0.82, `Video yükleniyor ${i + 1}/${media.videos.length}`);
      try {
        await uploadVideo(shopId, listingId, media.videos[i].local);
        videosUploaded += 1;
      } catch (error) {
        warnings.push(`Video ${i + 1} yüklenemedi: ${error.message}`);
      }
    }

    ctx.throwIfCancelled();
    ctx.progress(0.9, "Fiyatlar ve varyasyonlar");
    const inventory = await putInventory({ listingId, code, pricing, config, details, manifest, warnings });

    let state = "draft";
    if (getPublishOptions().state === "active") {
      ctx.progress(0.94, "Listing yayına alınıyor");
      try {
        await etsy.patchForm(`/shops/${shopId}/listings/${listingId}`, { state: "active" });
        state = "active";
      } catch (error) {
        warnings.push(`Yayına alınamadı, taslak olarak bırakıldı: ${error.message}`);
      }
    }

    ctx.progress(0.96, "Yayın kaydı Drive'a yazılıyor");
    const record = {
      schema: PUBLISH_SCHEMA,
      code,
      listingId,
      state,
      listingUrl: created.url || `https://www.etsy.com/listing/${listingId}`,
      editUrl: `https://www.etsy.com/your/shops/me/listing-editor/edit/${listingId}`,
      shopId,
      sku: code,
      manifestVersion: manifest.version || 1,
      images: uploads.length,
      video: videosUploaded > 0,
      videos: videosUploaded,
      variations: inventory.summary,
      attributes: attributes.applied,
      warnings,
      publishedAt: new Date().toISOString()
    };
    const file = await writePublishRecord(row, record, warnings);
    recordPublish(code, record, file);
    setPending(code, null);
    const doneText = state === "active" ? "Yayında" : "Taslak hazır";
    ctx.progress(1, warnings.length ? `${doneText} · ${warnings.length} uyarı` : doneText);
    return record;
  } catch (error) {
    if (listingId) {
      await etsy
        .del(`/listings/${listingId}`)
        .then(() => setPending(code, null))
        .catch((e) => console.warn(`[publish] ${code} yarım taslak silinemedi: ${e.message}`));
    }
    throw error;
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

export function registerPublishJob() {
  registerJobHandler(PUBLISH_JOB, { lane: "etsy", run: runPublish });
}

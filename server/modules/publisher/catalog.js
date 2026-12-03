// Product catalog on the publisher, read from Drive. A sync costs a handful of
// API calls regardless of catalogue size: one listing of product folders, one
// query for every manifest.json/publish.json, then downloads of changed files.

import path from "node:path";
import fs from "node:fs/promises";
import { dataDir } from "../../config/paths.js";
import { getDb, parseJson } from "../../db/database.js";
import { AppError } from "../../core/errors.js";
import { getSetting, setSetting } from "../../core/settings.js";
import {
  FOLDER_MIME_TYPE,
  PRODUCTS_FOLDER,
  downloadFile,
  downloadJson,
  driveClient,
  driveStatus,
  findChild,
  folderUrl,
  listChildren,
  queryFiles,
  rootFolderId
} from "../shared/googleDrive.js";

const thumbDir = path.join(dataDir, "cache", "catalog");

export async function syncCatalog() {
  if (!driveStatus().configured) throw new AppError("Drive bağlı değil (Sistem › Bağlantılar).", 409);
  const drive = driveClient();
  const db = getDb();
  const productsFolder = await findChild(drive, rootFolderId(), PRODUCTS_FOLDER, FOLDER_MIME_TYPE);
  if (!productsFolder) {
    db.prepare("DELETE FROM catalog").run();
    return finishSync(0, 0);
  }

  const folders = new Map(
    (await listChildren(drive, productsFolder.id)).filter((f) => f.mimeType === FOLDER_MIME_TYPE).map((f) => [f.id, f.name])
  );
  const files = await queryFiles(drive, "(name = 'manifest.json' or name = 'publish.json') and trashed = false");
  const byCode = new Map();
  for (const file of files) {
    const parent = (file.parents || []).find((p) => folders.has(p));
    if (!parent) continue;
    const code = folders.get(parent);
    const entry = byCode.get(code) || { code, folderId: parent };
    entry[file.name === "manifest.json" ? "manifest" : "publish"] = file;
    byCode.set(code, entry);
  }

  const cached = new Map(db.prepare("SELECT * FROM catalog").all().map((r) => [r.code, r]));
  let updated = 0;
  for (const entry of byCode.values()) {
    if (!entry.manifest) continue; // folder still uploading: manifest is written last
    const row = cached.get(entry.code);
    const manifestChanged = !row || row.manifest_modified !== entry.manifest.modifiedTime;
    const publishChanged = (entry.publish?.modifiedTime || null) !== (row?.publish_modified || null);
    if (!manifestChanged && !publishChanged) continue;
    const manifest = manifestChanged ? await downloadJson(drive, entry.manifest.id) : parseJson(row.manifest_json);
    // No publish.json on Drive yet but a local record exists: the Drive write
    // failed after publishing, so the local record is kept.
    const publish = entry.publish
      ? publishChanged
        ? await downloadJson(drive, entry.publish.id)
        : parseJson(row.publish_json)
      : parseJson(row?.publish_json);
    db.prepare(
      `INSERT INTO catalog (code, folder_id, manifest_file_id, manifest_modified, manifest_json, publish_file_id, publish_modified, publish_json, synced_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
       ON CONFLICT (code) DO UPDATE SET folder_id = excluded.folder_id, manifest_file_id = excluded.manifest_file_id,
         manifest_modified = excluded.manifest_modified, manifest_json = excluded.manifest_json,
         publish_file_id = excluded.publish_file_id, publish_modified = excluded.publish_modified,
         publish_json = excluded.publish_json, synced_at = excluded.synced_at`
    ).run(
      entry.code,
      entry.folderId,
      entry.manifest.id,
      entry.manifest.modifiedTime,
      JSON.stringify(manifest),
      entry.publish?.id || null,
      entry.publish?.modifiedTime || null,
      publish ? JSON.stringify(publish) : null
    );
    updated += 1;
  }
  for (const code of cached.keys()) {
    if (!byCode.get(code)?.manifest) db.prepare("DELETE FROM catalog WHERE code = ?").run(code);
  }
  return finishSync(byCode.size, updated);
}

function finishSync(total, updated) {
  const at = new Date().toISOString();
  setSetting("catalog.syncedAt", at);
  return { total, updated, syncedAt: at };
}

function toDto(row) {
  const m = parseJson(row.manifest_json, {});
  const publish = parseJson(row.publish_json);
  return {
    code: row.code,
    title: m.listing?.title || "",
    tags: m.listing?.tags || [],
    sectionName: m.listing?.sectionName || "",
    setSize: m.product?.setSize || 1,
    orientation: m.product?.orientation || "vertical",
    images: m.media?.images?.length || 0,
    hasVideo: Boolean(m.media?.video),
    videos: m.media?.videos?.length || (m.media?.video ? 1 : 0),
    kind: m.product?.kind || "standard",
    sets: m.product?.sets || null,
    version: m.version || 1,
    pushedAt: m.pushedAt || null,
    deliveryUrl: m.delivery?.url || null,
    folderUrl: folderUrl(row.folder_id),
    priceKey: m.product?.priceKey || "1",
    status: publish?.listingId ? "published" : "ready",
    publish: publish
      ? {
          listingId: publish.listingId,
          state: publish.state || "draft",
          listingUrl: publish.listingUrl,
          editUrl: publish.editUrl || null,
          publishedAt: publish.publishedAt,
          warnings: publish.warnings || [],
          outdated: (m.version || 1) > (publish.manifestVersion || 1)
        }
      : null,
    thumbUrl: m.media?.images?.length ? `/api/catalog/${row.code}/thumb?v=${m.version || 1}` : null
  };
}

export function listCatalog({ q = "" } = {}) {
  const search = String(q).trim().toUpperCase();
  const rows = getDb().prepare("SELECT * FROM catalog").all().map(toDto);
  const filtered = search
    ? rows.filter((p) => p.code.includes(search) || p.title.toUpperCase().includes(search) || p.tags.some((t) => t.toUpperCase().includes(search)))
    : rows;
  // Exact SKU first, then newest pushes.
  filtered.sort((a, b) => (b.code === search) - (a.code === search) || String(b.pushedAt).localeCompare(String(a.pushedAt)));
  return { products: filtered, syncedAt: getSetting("catalog.syncedAt"), total: rows.length };
}

export function getCatalogRow(code) {
  const row = getDb().prepare("SELECT * FROM catalog WHERE code = ?").get(String(code).toUpperCase());
  if (!row) throw new AppError(`Katalogda yok: ${code}`, 404);
  return row;
}

// First listing image, downloaded once per manifest version and cached.
export async function catalogThumb(code) {
  const row = getCatalogRow(code);
  const m = parseJson(row.manifest_json, {});
  const first = m.media?.images?.[0];
  if (!first) throw new AppError("Görsel yok.", 404);
  const target = path.join(thumbDir, `${row.code}-v${m.version || 1}.jpg`);
  try {
    await fs.access(target);
    return target;
  } catch {}
  const drive = driveClient();
  const listing = await findChild(drive, row.folder_id, "listing", FOLDER_MIME_TYPE);
  const file = listing && (await findChild(drive, listing.id, path.posix.basename(first.file)));
  if (!file) throw new AppError("Görsel Drive'da bulunamadı.", 404);
  return downloadFile(drive, file.id, target);
}

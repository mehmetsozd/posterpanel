// What happened to our products on the Windows machine. The publisher writes
// <root>/products/<code>/publish.json after creating the Etsy listing; the
// studio only ever reads that file from Drive — it never asks Etsy.

import { getDb } from "../../db/database.js";
import { getSetting, setSetting } from "../../core/settings.js";
import { FOLDER_MIME_TYPE, PRODUCTS_FOLDER, downloadJson, driveClient, driveErrorMessage, driveStatus, findChild, listChildren, queryFiles, rootFolderId } from "../shared/googleDrive.js";
import { setPublishRecord } from "./products.js";

const MIN_INTERVAL_MS = 60_000;
let inflight = null;
let lastRun = 0;

export function publishSyncInfo() {
  return getSetting("studio.publishSync") || { syncedAt: null, published: 0 };
}

export function syncPublishStatus({ force = false } = {}) {
  if (inflight) return inflight;
  if (!force && Date.now() - lastRun < MIN_INTERVAL_MS) return Promise.resolve({ ...publishSyncInfo(), skipped: true });
  inflight = run().finally(() => {
    inflight = null;
    lastRun = Date.now();
  });
  return inflight;
}

async function run() {
  if (!driveStatus().configured) return { ...publishSyncInfo(), error: "Drive bağlı değil." };
  try {
    const drive = driveClient();
    const db = getDb();
    const productsFolder = await findChild(drive, rootFolderId(), PRODUCTS_FOLDER, FOLDER_MIME_TYPE);
    if (!productsFolder) return save(0, 0);
    const folders = new Map((await listChildren(drive, productsFolder.id)).filter((f) => f.mimeType === FOLDER_MIME_TYPE).map((f) => [f.id, f.name]));
    const files = await queryFiles(drive, "name = 'publish.json' and trashed = false");
    const seen = { ...(getSetting("studio.publishSeen") || {}) };
    const known = new Set(db.prepare("SELECT code FROM products").all().map((r) => r.code));
    const present = new Set();
    let changed = 0;
    for (const file of files) {
      const code = folders.get((file.parents || []).find((p) => folders.has(p)));
      if (!code || !known.has(code)) continue;
      present.add(code);
      if (seen[code] === file.modifiedTime) continue;
      if (setPublishRecord(code, await downloadJson(drive, file.id))) changed += 1;
      seen[code] = file.modifiedTime;
    }
    // publish.json removed on Drive (listing deleted and product re-pushed).
    for (const code of Object.keys(seen)) {
      if (present.has(code)) continue;
      delete seen[code];
      if (known.has(code) && setPublishRecord(code, null)) changed += 1;
    }
    setSetting("studio.publishSeen", seen);
    return save(present.size, changed);
  } catch (error) {
    return { ...publishSyncInfo(), error: driveErrorMessage(error) };
  }
}

function save(published, changed) {
  const info = { syncedAt: new Date().toISOString(), published };
  setSetting("studio.publishSync", info);
  return { ...info, changed };
}

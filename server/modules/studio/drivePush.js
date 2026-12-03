// Drive stage: mirrors outbox/ to <root>/products/<code>/ and writes
// manifest.json LAST with status "ready". The publisher only lists products
// whose manifest exists, so it never sees a half-uploaded folder.

import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { getStage } from "./products.js";
import { listFiles } from "./audit.js";
import { productPath } from "./workspace.js";
import {
  PRODUCTS_FOLDER,
  driveClient,
  driveErrorMessage,
  ensureFolder,
  folderUrl,
  listTree,
  rootFolderId,
  shareWithLink,
  trashFile,
  uploadFile,
  uploadJson
} from "../shared/googleDrive.js";

async function md5(filePath) {
  return crypto.createHash("md5").update(await fs.readFile(filePath)).digest("hex");
}

export async function runDrivePush(ctx, product) {
  const code = product.code;
  if (getStage(code, "audit").status !== "done") throw new Error("İz denetimi geçmemiş ürün gönderilemez.");
  const outbox = productPath(code, "outbox");
  const manifest = JSON.parse(await fs.readFile(path.join(outbox, "manifest.json"), "utf8"));
  const files = (await listFiles(outbox)).filter((f) => f !== "manifest.json");

  try {
    const drive = driveClient();
    const productsId = await ensureFolder(drive, rootFolderId(), PRODUCTS_FOLDER);
    const productId = await ensureFolder(drive, productsId, code);
    const remote = await listTree(drive, productId);
    const folderIds = new Map([["", productId]]);

    async function folderFor(relativeDir) {
      if (folderIds.has(relativeDir)) return folderIds.get(relativeDir);
      const parent = path.posix.dirname(relativeDir);
      const parentId = await folderFor(parent === "." ? "" : parent);
      const id = await ensureFolder(drive, parentId, path.posix.basename(relativeDir));
      folderIds.set(relativeDir, id);
      return id;
    }

    let uploaded = 0;
    let skipped = 0;
    for (let i = 0; i < files.length; i++) {
      ctx.throwIfCancelled();
      const relative = files[i];
      const absolute = path.join(outbox, relative);
      ctx.progress(i / (files.length + 1), `${i + 1}/${files.length} · ${relative}`);
      const existing = remote[relative];
      // Unchanged files (same md5) are not re-uploaded on a re-push.
      if (existing && existing.md5Checksum === (await md5(absolute))) {
        skipped += 1;
        continue;
      }
      const dir = path.posix.dirname(relative);
      await uploadFile(drive, await folderFor(dir === "." ? "" : dir), absolute, path.posix.basename(relative), existing?.id);
      uploaded += 1;
    }

    // Remove remote files that are no longer part of the product (e.g. fewer mockups).
    const keep = new Set([...files, "manifest.json", "publish.json"]);
    let removed = 0;
    for (const [relative, item] of Object.entries(remote)) {
      if (!keep.has(relative)) {
        await trashFile(drive, item.id);
        removed += 1;
      }
    }

    // Digital downloads: the buyer gets a view link to print/ (all ratios,
    // JPG + PDF). Same folder id across re-pushes, so the link never changes.
    ctx.progress(0.97, "Dijital teslim linki hazırlanıyor");
    const printFolderId = await folderFor("print");
    const deliveryUrl = await shareWithLink(drive, printFolderId);

    ctx.progress(0.98, "manifest.json yazılıyor");
    const pushedAt = new Date().toISOString();
    const previousVersion = Number(remote["manifest.json"] ? (getStage(code, "drive").meta?.version || 0) : 0);
    const version = previousVersion + 1;
    await uploadJson(drive, productId, "manifest.json", { ...manifest, status: "ready", version, pushedAt, delivery: { printFolderId, url: deliveryUrl } }, remote["manifest.json"]?.id);

    return { folderId: productId, folderUrl: folderUrl(productId), deliveryUrl, files: files.length + 1, uploaded, skipped, removed, version, pushedAt };
  } catch (error) {
    throw new Error(driveErrorMessage(error));
  }
}

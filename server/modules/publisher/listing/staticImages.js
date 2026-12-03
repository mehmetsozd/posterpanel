// Fixed images appended after the mockups on every listing (size chart, shop
// info…). Uploaded on the publisher; scrubbed and audited on the way in, since
// they are often made in Photoshop on the same Mac as everything else.

import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { dataDir } from "../../../config/paths.js";
import { AppError } from "../../../core/errors.js";
import { readImageInfo } from "../../../core/images.js";
import { getSetting, setSetting } from "../../../core/settings.js";
import { auditFile, scrubFile } from "../../../core/traceScrub.js";

export const MAX_STATIC_IMAGES = 5;
const dir = path.join(dataDir, "static-images");

export function listStaticImages() {
  return (getSetting("listing.staticImages") || []).map((img) => ({ ...img, url: `/api/listing-settings/static-images/${img.id}/file` }));
}

function store(list) {
  setSetting("listing.staticImages", list.map(({ url, ...rest }) => rest));
  return listStaticImages();
}

export async function addStaticImage(file) {
  const list = listStaticImages();
  if (list.length >= MAX_STATIC_IMAGES) throw new AppError(`En fazla ${MAX_STATIC_IMAGES} sabit görsel eklenebilir.`, 422);
  const head = await fs.readFile(file.path);
  let info;
  try {
    info = readImageInfo(head);
  } catch (error) {
    throw new AppError(error.message, 422);
  }
  if (!["jpg", "png"].includes(info.format)) throw new AppError("Sadece JPG ya da PNG yüklenebilir.", 422);

  const id = crypto.randomBytes(6).toString("hex");
  const target = path.join(dir, `${id}.${info.format}`);
  await fs.mkdir(dir, { recursive: true });
  await scrubFile(file.path, target);
  const audit = await auditFile(target);
  if (!audit.ok) {
    await fs.rm(target, { force: true });
    throw new AppError(`Görsel temizlenemedi: ${audit.findings.map((f) => f.issue).join(", ")}`, 422);
  }
  const stat = await fs.stat(target);
  return store([...list, { id, file: path.basename(target), width: info.width, height: info.height, bytes: stat.size, addedAt: new Date().toISOString() }]);
}

export async function removeStaticImage(id) {
  const list = listStaticImages();
  const item = list.find((i) => i.id === id);
  if (!item) throw new AppError("Görsel bulunamadı.", 404);
  await fs.rm(path.join(dir, item.file), { force: true });
  return store(list.filter((i) => i.id !== id));
}

export function reorderStaticImages(ids) {
  const list = listStaticImages();
  if (!Array.isArray(ids) || ids.length !== list.length || !ids.every((id) => list.some((i) => i.id === id))) {
    throw new AppError("Geçersiz sıralama.", 422);
  }
  return store(ids.map((id) => list.find((i) => i.id === id)));
}

export function staticImagePath(id) {
  const item = listStaticImages().find((i) => i.id === id);
  if (!item) throw new AppError("Görsel bulunamadı.", 404);
  return path.join(dir, item.file);
}

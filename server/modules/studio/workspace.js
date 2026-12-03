import fs from "node:fs/promises";
import path from "node:path";
import { workspaceDir } from "../../config/paths.js";

// data/workspace/<code>/
//   source/     uploaded originals (1.png, 2.jpg …)
//   ready/      multi products: finished listing images, used as-is
//   upscaled/   Photoshop upscale output (1.jpg …)
//   exports/    <ratio>/artwork[-n].jpg + print[-n].pdf  (scrubbed in place)
//   mockups/    m<rowId>.jpg (one per listing-image row; scrubbed in place)
//   video/      video.mp4 | multi: video-1.mp4, video-2.mp4  (scrubbed)
//   outbox/     exactly what goes to Drive, neutral names — built by the audit stage
//   thumbs/     local UI previews only (never leave the Mac)
//   temp/       JSX scripts + result files
export const SUBDIRS = ["source", "ready", "upscaled", "exports", "mockups", "video", "outbox", "thumbs", "temp"];

export function productDir(code) {
  if (!/^[A-Z0-9]{6}$/.test(code)) throw new Error(`Geçersiz ürün kodu: ${code}`);
  return path.join(workspaceDir, code);
}

export function productPath(code, ...parts) {
  return path.join(productDir(code), ...parts);
}

export async function ensureProductDirs(code) {
  for (const sub of SUBDIRS) await fs.mkdir(productPath(code, sub), { recursive: true });
}

export async function resetDir(code, sub) {
  const dir = productPath(code, sub);
  await fs.rm(dir, { recursive: true, force: true });
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

export async function removeProductDir(code) {
  await fs.rm(productDir(code), { recursive: true, force: true });
}

// URL the UI uses to show a workspace file (served by routes.js).
export function fileUrl(code, relative, version) {
  if (!relative) return null;
  const v = version ? `?v=${encodeURIComponent(version)}` : "";
  return `/api/studio/files/${code}/${relative.split(path.sep).join("/")}${v}`;
}

export async function exists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

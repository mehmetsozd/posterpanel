import fs from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const inflight = new Map();

// Local-only UI previews via macOS `sips` (ships with the OS — no native deps).
// Thumbnails never leave the Mac, so they are not scrubbed.
export function makeThumb(srcPath, dstPath, maxSize = 720) {
  if (inflight.has(dstPath)) return inflight.get(dstPath);
  const task = (async () => {
    await fs.mkdir(path.dirname(dstPath), { recursive: true });
    const tmp = `${dstPath}.tmp.jpg`;
    await execFileAsync("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "82", "-Z", String(maxSize), srcPath, "--out", tmp]);
    await fs.rename(tmp, dstPath);
    return dstPath;
  })().finally(() => inflight.delete(dstPath));
  inflight.set(dstPath, task);
  return task;
}

export async function ensureThumb(srcPath, dstPath, maxSize) {
  try {
    const [src, dst] = await Promise.all([fs.stat(srcPath), fs.stat(dstPath)]);
    if (dst.mtimeMs >= src.mtimeMs) return dstPath;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  return makeThumb(srcPath, dstPath, maxSize);
}

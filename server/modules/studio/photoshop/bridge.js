import fs from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { photoshop } from "../config.js";

const execFileAsync = promisify(execFile);
const DEFAULT_TIMEOUT_MS = 15 * 60 * 1000;
const POLL_MS = 1000;

export function jsxString(value) {
  return `"${String(value)
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t")}"`;
}

function escapeAppleScript(value) {
  return String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

export async function assertPhotoshopAvailable() {
  if (process.platform !== "darwin") throw new Error("Photoshop otomasyonu sadece macOS'ta çalışır.");
  try {
    await execFileAsync("open", ["-Ra", photoshop.appName]);
  } catch {
    throw new Error(`Photoshop bulunamadı: ${photoshop.appName}`);
  }
}

// Writes the script, asks Photoshop to run it via AppleScript and waits for the
// JSON result file the script writes (see PRELUDE in jsx.js). The .jsx/.json
// pair is kept on failure so the exact script can be re-run by hand.
export async function runJsx({ tempDir, name, body, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  await fs.mkdir(tempDir, { recursive: true });
  const stamp = `${name}-${Date.now()}`;
  const jsxPath = path.join(tempDir, `${stamp}.jsx`);
  const resultPath = path.join(tempDir, `${stamp}.json`);
  await fs.writeFile(jsxPath, body(resultPath), "utf8");

  await execFileAsync("osascript", [
    "-e", `tell application "${escapeAppleScript(photoshop.appName)}"`,
    "-e", "activate",
    "-e", `do javascript file (POSIX file "${escapeAppleScript(jsxPath)}")`,
    "-e", "end tell"
  ], { timeout: timeoutMs });

  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const text = await fs.readFile(resultPath, "utf8").catch((e) => (e.code === "ENOENT" ? null : Promise.reject(e)));
    if (text != null) {
      let result;
      try {
        result = JSON.parse(text);
      } catch {
        throw new Error(`Photoshop sonucu okunamadı: ${text.slice(0, 200)}`);
      }
      if (!result.success) throw new Error(`Photoshop: ${result.error || "bilinmeyen hata"} (script: ${jsxPath})`);
      await Promise.allSettled([fs.rm(jsxPath, { force: true }), fs.rm(resultPath, { force: true })]);
      return result;
    }
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
  throw new Error(`Photoshop ${Math.round(timeoutMs / 60000)} dakika içinde yanıt vermedi (script: ${jsxPath}).`);
}

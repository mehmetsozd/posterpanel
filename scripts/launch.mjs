// Launcher for both machines (start-windows.bat / start-mac.command / npm start).
//
//   1. first run: creates .env (publisher on Windows, studio on macOS)
//   2. publisher only: pulls the latest version from GitHub
//   3. installs packages when package-lock.json changed
//   4. builds the UI when the code changed
//   5. starts the server; exit code 75 means "update requested from the panel"
//      → go back to step 2.
//
// The Mac is where the code is written, so studio mode never pulls or resets;
// the Windows machine only ever follows GitHub.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = path.join(root, "data");
const statePath = path.join(dataDir, "launch-state.json");
const requestPath = path.join(dataDir, "update-request.json");
const RESTART_CODE = 75;
const isWindows = process.platform === "win32";

const say = (text) => console.log(`\n[panel] ${text}`);

function fail(text) {
  console.error(`\n[panel] ${text}\n`);
  process.exit(1);
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

function writeState(patch) {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(statePath, JSON.stringify({ ...readJson(statePath, {}), ...patch }, null, 2));
}

function git(args, { quiet = true } = {}) {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8", stdio: quiet ? "pipe" : "inherit", timeout: 120_000 });
  return { ok: result.status === 0, out: String(result.stdout || "").trim(), err: String(result.stderr || result.error?.message || "").trim() };
}

function ensureNode() {
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 13)) {
    fail(`Node.js ${process.version} çok eski. https://nodejs.org adresinden LTS sürümünü kurup tekrar dene.`);
  }
}

function ensureEnv() {
  const envPath = path.join(root, ".env");
  if (!fs.existsSync(envPath)) {
    const mode = isWindows ? "publisher" : "studio";
    const example = fs.readFileSync(path.join(root, ".env.example"), "utf8");
    fs.writeFileSync(envPath, example.replace(/^APP_MODE=.*$/m, `APP_MODE=${mode}`));
    say(`.env oluşturuldu (APP_MODE=${mode}).`);
  }
  const mode = /^APP_MODE=(.*)$/m.exec(fs.readFileSync(envPath, "utf8"))?.[1]?.trim().toLowerCase();
  if (mode !== "studio" && mode !== "publisher") fail(`.env içinde APP_MODE=${mode || "(boş)"} — studio ya da publisher olmalı.`);
  return mode;
}

// Publisher follows GitHub. A normal start fast-forwards; "force" (asked for
// explicitly in the panel) throws away local edits to tracked files. data/ and
// .env are untracked, so connections and settings always survive.
// Returns true when the code on disk changed.
function update({ force }) {
  if (!git(["rev-parse", "--is-inside-work-tree"]).ok) {
    say("Bu klasör bir git deposu değil; otomatik güncelleme kapalı. (Kurulum: git clone ile indir.)");
    return false;
  }
  const before = git(["rev-parse", "--short", "HEAD"]).out;
  say("GitHub'dan güncelleme kontrol ediliyor…");
  const fetched = git(["fetch", "--prune", "origin"]);
  if (!fetched.ok) {
    say(`Güncelleme alınamadı (internet ya da GitHub girişi?). Mevcut sürümle devam ediliyor.\n        ${fetched.err.split("\n")[0]}`);
    writeState({ lastUpdate: { ok: false, error: fetched.err.split("\n")[0], at: new Date().toISOString() } });
    return false;
  }
  const branch = git(["rev-parse", "--abbrev-ref", "HEAD"]).out || "main";
  const result = force ? git(["reset", "--hard", `origin/${branch}`]) : git(["merge", "--ff-only", `origin/${branch}`]);
  const after = git(["rev-parse", "--short", "HEAD"]).out;
  if (!result.ok) {
    const reason = result.err.split("\n")[0] || "bilinmeyen hata";
    say(`Güncelleme uygulanamadı: ${reason}\n        Panelde Sistem › Güncelleme › "Zorla eşitle" ile düzeltebilirsin.`);
    writeState({ lastUpdate: { ok: false, error: reason, at: new Date().toISOString() } });
    return false;
  }
  say(before === after ? `Sürüm güncel (${after}).` : `Güncellendi: ${before} → ${after}`);
  writeState({ lastUpdate: { ok: true, from: before, to: after, at: new Date().toISOString() } });
  return before !== after;
}

function lockHash() {
  const file = path.join(root, "package-lock.json");
  return fs.existsSync(file) ? crypto.createHash("sha1").update(fs.readFileSync(file)).digest("hex") : "none";
}

function ensurePackages() {
  const hash = lockHash();
  if (fs.existsSync(path.join(root, "node_modules", "vite")) && readJson(statePath, {}).deps === hash) return;
  say("Paketler kuruluyor — ilk seferde birkaç dakika sürebilir…");
  // npm ci never rewrites package-lock.json, so the working tree stays clean
  // and the next pull cannot be blocked by a lockfile change. Optional
  // packages must stay in: the UI bundler ships its per-platform binary as one.
  const result = spawnSync(isWindows ? "npm.cmd" : "npm", ["ci", "--no-audit", "--no-fund"], { cwd: root, stdio: "inherit", shell: isWindows });
  if (result.status !== 0) fail("Paket kurulumu başarısız. Yukarıdaki mesajı kontrol et.");
  writeState({ deps: hash });
}

// Source fingerprint: the git commit when available, otherwise newest mtime.
function sourceRev() {
  const head = git(["rev-parse", "HEAD"]);
  const dirty = head.ok ? git(["status", "--porcelain", "--", "src", "index.html", "vite.config.js"]).out : "";
  if (head.ok && !dirty) return head.out;
  let newest = 0;
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else newest = Math.max(newest, fs.statSync(full).mtimeMs);
    }
  };
  walk(path.join(root, "src"));
  return `mtime:${Math.round(newest)}`;
}

function ensureBuild() {
  const rev = sourceRev();
  if (fs.existsSync(path.join(root, "dist", "index.html")) && readJson(statePath, {}).build === rev) return;
  say("Arayüz derleniyor…");
  const result = spawnSync(process.execPath, [path.join(root, "node_modules", "vite", "bin", "vite.js"), "build"], { cwd: root, stdio: "inherit" });
  if (result.status !== 0) fail("Arayüz derlenemedi. Yukarıdaki mesajı kontrol et.");
  writeState({ build: rev });
}

function runServer(openBrowser) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(root, "server", "index.js")], {
      cwd: root,
      stdio: "inherit",
      env: { ...process.env, LAUNCHER: "1", OPEN_BROWSER: openBrowser ? "1" : "0" }
    });
    const forward = (signal) => child.kill(signal);
    process.on("SIGINT", forward);
    process.on("SIGTERM", forward);
    child.on("exit", (code) => {
      process.off("SIGINT", forward);
      process.off("SIGTERM", forward);
      resolve(code ?? 0);
    });
  });
}

ensureNode();
const mode = ensureEnv();
let first = true;
for (;;) {
  const request = readJson(requestPath, null);
  fs.rmSync(requestPath, { force: true });
  if (mode === "publisher" && process.env.NO_UPDATE !== "1") {
    const changed = update({ force: Boolean(request?.force) });
    // This file may be part of the update, and Node has the old copy loaded:
    // hand over to a fresh launcher so the new install/build steps apply.
    if (changed) {
      const next = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], { cwd: root, stdio: "inherit" });
      process.exit(next.status ?? 1);
    }
  }
  ensurePackages();
  ensureBuild();
  const code = await runServer(first);
  first = false;
  if (code !== RESTART_CODE) process.exit(code);
  say("Panel yeniden başlatılıyor…");
}

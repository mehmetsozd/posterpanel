// Version + update from GitHub. The code only ever changes on the Mac and is
// pushed to GitHub; the Windows machine follows it. Applying an update is the
// launcher's job (scripts/launch.mjs): we leave a request file and exit with
// code 75, the launcher pulls, reinstalls/rebuilds if needed and starts us again.

import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { dataDir, rootDir } from "../../config/paths.js";
import { AppError } from "../../core/errors.js";
import { listJobs } from "../../core/jobQueue.js";

const execFileAsync = promisify(execFile);
const RESTART_CODE = 75;
const requestPath = path.join(dataDir, "update-request.json");
const statePath = path.join(dataDir, "launch-state.json");

async function git(args, timeout = 30_000) {
  try {
    const { stdout } = await execFileAsync("git", args, { cwd: rootDir, timeout, windowsHide: true });
    return { ok: true, out: stdout.trim() };
  } catch (error) {
    return { ok: false, out: "", error: String(error.stderr || error.message || error).trim().split("\n")[0] };
  }
}

function lastLaunchUpdate() {
  try {
    return JSON.parse(fs.readFileSync(statePath, "utf8")).lastUpdate || null;
  } catch {
    return null;
  }
}

// Credentials embedded in a remote URL must never reach the browser.
function cleanRemote(url) {
  return String(url || "").replace(/\/\/[^@/]+@/, "//");
}

export async function versionInfo() {
  const managed = process.env.LAUNCHER === "1";
  const inside = await git(["rev-parse", "--is-inside-work-tree"]);
  if (!inside.ok) return { repo: false, managed, lastUpdate: lastLaunchUpdate() };
  const [head, branch, remote] = await Promise.all([
    git(["log", "-1", "--format=%h|%cI|%s"]),
    git(["rev-parse", "--abbrev-ref", "HEAD"]),
    git(["remote", "get-url", "origin"])
  ]);
  const [rev, date, ...subject] = head.out.split("|");
  return {
    repo: true,
    managed,
    rev: rev || null,
    date: date || null,
    subject: subject.join("|") || null,
    branch: branch.out || null,
    remote: remote.ok ? cleanRemote(remote.out) : null,
    lastUpdate: lastLaunchUpdate()
  };
}

export async function checkUpdate() {
  const info = await versionInfo();
  if (!info.repo) return { ...info, behind: 0, commits: [], error: "Bu klasör bir git deposu değil." };
  if (!info.remote) return { ...info, behind: 0, commits: [], error: "GitHub adresi (origin) tanımlı değil." };
  const fetched = await git(["fetch", "--prune", "origin"], 60_000);
  if (!fetched.ok) return { ...info, behind: 0, commits: [], error: `GitHub'a ulaşılamadı: ${fetched.error}` };
  const range = `HEAD..origin/${info.branch}`;
  const [count, log, ahead] = await Promise.all([
    git(["rev-list", "--count", range]),
    git(["log", range, "--format=%h|%cI|%s", "-n", "30"]),
    git(["rev-list", "--count", `origin/${info.branch}..HEAD`])
  ]);
  if (!count.ok) return { ...info, behind: 0, commits: [], error: `origin/${info.branch} bulunamadı.` };
  const commits = log.out
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [rev, date, ...subject] = line.split("|");
      return { rev, date, subject: subject.join("|") };
    });
  return { ...info, behind: Number(count.out) || 0, ahead: Number(ahead.out) || 0, commits, checkedAt: new Date().toISOString() };
}

export function requestRestart({ force = false } = {}) {
  if (process.env.LAUNCHER !== "1") {
    throw new AppError("Panel başlatıcı ile açılmadı (start-windows.bat / start-mac.command); buradan yeniden başlatılamaz.", 409);
  }
  const busy = listJobs({ status: "running", limit: 5 });
  if (busy.length) throw new AppError(`Çalışan ${busy.length} iş var; bitince tekrar dene.`, 409);
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(requestPath, JSON.stringify({ force: Boolean(force), at: new Date().toISOString() }));
  // Give the HTTP response time to flush before the process goes away.
  setTimeout(() => process.exit(RESTART_CODE), 400);
  return { restarting: true };
}

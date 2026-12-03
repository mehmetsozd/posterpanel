import os from "node:os";
import { Router } from "express";
import { APP_MODE } from "../../config/env.js";
import { getShieldStatus } from "../../core/etsyShield.js";
import { enqueueJob, listJobs } from "../../core/jobQueue.js";
import { checkUpdate, requestRestart, versionInfo } from "./update.js";

export const systemRoutes = Router();

const startedAt = new Date().toISOString();
const pkgVersion = process.env.npm_package_version || "0.1.0";

systemRoutes.get("/", async (_req, res) => {
  const [lastDiagnostics] = listJobs({ status: "done", subjectType: "system", subjectId: "diagnostics", limit: 1 });
  res.json({
    mode: APP_MODE,
    version: pkgVersion,
    node: process.version,
    platform: process.platform,
    hostname: os.hostname(),
    startedAt,
    shield: getShieldStatus(),
    build: await versionInfo(),
    diagnostics: lastDiagnostics ? { ...lastDiagnostics.result, jobId: lastDiagnostics.id } : null
  });
});

systemRoutes.post("/diagnostics", (_req, res) => {
  const job = enqueueJob({
    kind: "system.diagnostics",
    title: "Sistem teşhisi",
    subjectType: "system",
    subjectId: "diagnostics"
  });
  res.status(202).json({ job });
});

// ── Version / update from GitHub ────────────────────────────────────────────

systemRoutes.get("/update", async (_req, res) => {
  res.json(await checkUpdate());
});

// { force: true } discards local edits to tracked files on this machine.
systemRoutes.post("/update", (req, res) => {
  res.status(202).json(requestRestart({ force: Boolean(req.body?.force) }));
});

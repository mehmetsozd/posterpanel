import { Router } from "express";
import {
  buildAuthUrl,
  completeOAuth,
  disconnect,
  driveErrorMessage,
  driveStatus,
  refreshAccountInfo,
  setRootFolder
} from "./googleDrive.js";
import { AppError } from "../../core/errors.js";

export const driveRoutes = Router();

driveRoutes.get("/status", (_req, res) => res.json(driveStatus()));

driveRoutes.get("/oauth/start", (req, res) => res.redirect(buildAuthUrl(localOrigin(req.query.return))));

driveRoutes.get("/oauth/callback", async (req, res) => {
  try {
    const returnTo = await completeOAuth({ code: req.query.code, state: req.query.state });
    res.redirect(`${returnTo}/sistem?drive=connected`);
  } catch (error) {
    res.status(400).send(`<p style="font-family:sans-serif">Drive bağlantısı başarısız: ${escapeHtml(driveErrorMessage(error))}</p><p><a href="/sistem">Panele dön</a></p>`);
  }
});

driveRoutes.post("/root", async (req, res) => {
  setRootFolder(req.body?.folderId);
  res.json({ ...driveStatus(), ...(await safeTest()) });
});

driveRoutes.post("/test", async (_req, res) => {
  res.json({ ...driveStatus(), ...(await safeTest()) });
});

driveRoutes.post("/disconnect", (_req, res) => {
  disconnect();
  res.json(driveStatus());
});

async function safeTest() {
  try {
    return { test: { ok: true, ...(await refreshAccountInfo()) } };
  } catch (error) {
    if (error instanceof AppError && error.status === 409) return { test: { ok: false, error: error.message } };
    return { test: { ok: false, error: driveErrorMessage(error) } };
  }
}

// Only ever bounce back to a localhost origin (no open redirect).
function localOrigin(referer) {
  try {
    const url = new URL(referer);
    return ["localhost", "127.0.0.1"].includes(url.hostname) ? url.origin : "";
  } catch {
    return "";
  }
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}

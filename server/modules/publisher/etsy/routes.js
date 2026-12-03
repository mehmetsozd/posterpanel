import { Router } from "express";
import { AppError } from "../../../core/errors.js";
import { getSetting, setSetting } from "../../../core/settings.js";
import { getAppCredentials, getTokens } from "./client.js";
import { buildAuthorizeUrl, completeAuthorization, disconnect, getShop, redirectUri, refreshShop } from "./oauth.js";
import {
  configIssues,
  createSection,
  describeTaxonomy,
  getShopConfig,
  loadShopOptions,
  saveShopConfig,
  shareShopMeta
} from "./shop.js";

export const etsyRoutes = Router();

function mask(value) {
  if (!value) return null;
  return value.length <= 8 ? "••••" : `${value.slice(0, 4)}••••${value.slice(-4)}`;
}

function status() {
  const app = getAppCredentials();
  const tokens = getTokens();
  const config = getShopConfig();
  return {
    app: { configured: Boolean(app.keystring && app.sharedSecret), keystring: mask(app.keystring) },
    redirectUri: redirectUri(),
    connected: Boolean(tokens?.refreshToken),
    tokenExpiresAt: tokens?.expiresAt || null,
    shop: getShop(),
    config,
    issues: configIssues(config),
    sharedMetaAt: getSetting("etsy.sharedMetaAt")
  };
}

etsyRoutes.get("/status", (_req, res) => res.json(status()));

etsyRoutes.put("/app", (req, res) => {
  const keystring = String(req.body?.keystring || "").trim();
  const sharedSecret = String(req.body?.sharedSecret || "").trim();
  if (!/^[a-z0-9]{16,}$/i.test(keystring)) throw new AppError("Keystring geçersiz görünüyor.", 422);
  if (!/^[a-z0-9]{6,}$/i.test(sharedSecret)) throw new AppError("Shared secret geçersiz görünüyor.", 422);
  const previous = getAppCredentials();
  // A different app invalidates the existing tokens.
  if (previous.keystring && previous.keystring !== keystring) disconnect();
  setSetting("etsy.app", { keystring, sharedSecret });
  res.json(status());
});

etsyRoutes.get("/oauth/start", (req, res) => {
  res.redirect(buildAuthorizeUrl(localOrigin(req.query.return)));
});

etsyRoutes.get("/oauth/callback", async (req, res) => {
  try {
    const returnTo = await completeAuthorization({ code: req.query.code, state: req.query.state, error: req.query.error });
    res.redirect(`${returnTo}/etsy?etsy=connected`);
  } catch (error) {
    res
      .status(400)
      .send(`<p style="font-family:sans-serif">Etsy bağlantısı başarısız: ${escapeHtml(error.message)}</p><p><a href="/etsy">Panele dön</a></p>`);
  }
});

etsyRoutes.post("/disconnect", (_req, res) => {
  disconnect();
  res.json(status());
});

etsyRoutes.post("/refresh-shop", async (_req, res) => {
  await refreshShop();
  res.json(status());
});

etsyRoutes.get("/options", async (_req, res) => {
  res.json(await loadShopOptions());
});

etsyRoutes.put("/config", async (req, res) => {
  await saveShopConfig(req.body || {});
  res.json(status());
});

etsyRoutes.get("/taxonomy/:id", async (req, res) => {
  res.json(await describeTaxonomy(req.params.id));
});

etsyRoutes.post("/sections", async (req, res) => {
  res.status(201).json({ sections: await createSection(req.body?.title) });
});

etsyRoutes.post("/share-meta", async (_req, res) => {
  const meta = await shareShopMeta();
  res.json({ meta, status: status() });
});

function localOrigin(value) {
  try {
    const url = new URL(value);
    return ["localhost", "127.0.0.1"].includes(url.hostname) ? url.origin : "";
  } catch {
    return "";
  }
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}

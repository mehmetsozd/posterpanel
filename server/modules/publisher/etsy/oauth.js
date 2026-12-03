// Etsy OAuth 2.0 with PKCE, started and completed from the panel. After the
// token exchange the connected user's shop is resolved automatically.

import crypto from "node:crypto";
import { PORT, readEnv } from "../../../config/env.js";
import { AppError } from "../../../core/errors.js";
import { deleteSetting, getSetting, setSetting } from "../../../core/settings.js";
import { ETSY_TOKEN_URL, etsy, getTokens, requireAppCredentials, saveTokens } from "./client.js";

const AUTHORIZE_URL = "https://www.etsy.com/oauth/connect";
const STATE_TTL_MS = 10 * 60 * 1000;
export const SCOPES = ["listings_r", "listings_w", "listings_d", "shops_r", "shops_w", "profile_r", "transactions_r"];

const pending = new Map();

export function redirectUri() {
  return readEnv("ETSY_REDIRECT_URI", `http://localhost:${PORT}/api/etsy/oauth/callback`);
}

export function buildAuthorizeUrl(returnTo = "") {
  const { keystring } = requireAppCredentials();
  for (const [state, entry] of pending) if (Date.now() - entry.at > STATE_TTL_MS) pending.delete(state);
  const verifier = crypto.randomBytes(32).toString("base64url");
  const state = crypto.randomBytes(16).toString("hex");
  pending.set(state, { verifier, returnTo, at: Date.now() });
  const url = new URL(AUTHORIZE_URL);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: keystring,
    redirect_uri: redirectUri(),
    scope: SCOPES.join(" "),
    state,
    code_challenge: crypto.createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256"
  }).toString();
  return url.toString();
}

export async function completeAuthorization({ code, state, error }) {
  const entry = state ? pending.get(state) : null;
  if (error) throw new AppError(`Etsy yetkilendirmeyi reddetti: ${error}`, 400);
  if (!entry) throw new AppError("OAuth oturumu geçersiz ya da süresi dolmuş. Tekrar dene.", 400);
  pending.delete(state);
  if (!code) throw new AppError("Etsy yanıtında kod yok.", 400);

  const { keystring } = requireAppCredentials();
  const response = await fetch(ETSY_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: keystring,
      redirect_uri: redirectUri(),
      code,
      code_verifier: entry.verifier
    })
  });
  const text = await response.text();
  if (!response.ok) throw new AppError(`Etsy token alınamadı (${response.status}): ${text.slice(0, 300)}`, 502);
  saveTokens(JSON.parse(text));

  await refreshShop();
  return entry.returnTo;
}

// /users/me → shop_id → shop details. Etsy's user id is the numeric prefix of
// the access token, but /users/me is the documented way.
export async function refreshShop() {
  const me = await etsy.get("/users/me");
  if (!me?.shop_id) {
    throw new AppError("Bağlanan Etsy hesabının bir mağazası yok. Mağaza sahibi hesapla bağlan.", 409);
  }
  const shop = await etsy.get(`/shops/${me.shop_id}`);
  const info = {
    shopId: shop.shop_id,
    shopName: shop.shop_name,
    title: shop.title || null,
    url: shop.url || null,
    currency: shop.currency_code || null,
    userId: me.user_id,
    connectedAt: getSetting("etsy.shop")?.connectedAt || new Date().toISOString(),
    refreshedAt: new Date().toISOString()
  };
  setSetting("etsy.shop", info);
  return info;
}

export function getShop() {
  return getSetting("etsy.shop");
}

export function requireShopId() {
  const shop = getShop();
  if (!shop?.shopId || !getTokens()?.refreshToken) throw new AppError("Etsy mağazası bağlı değil.", 409);
  return shop.shopId;
}

export function disconnect() {
  deleteSetting("etsy.tokens");
  deleteSetting("etsy.shop");
}

// Etsy Open API v3 client (publisher only). Credentials and tokens live in the
// settings table so the whole connection is managed from the panel; .env
// values are only a fallback.
//
// Etsy rotates the refresh token on every refresh and invalidates the old one,
// so refreshed tokens are persisted immediately and refreshes are serialized.

import { readEnv } from "../../../config/env.js";
import { AppError } from "../../../core/errors.js";
import { getSetting, setSetting } from "../../../core/settings.js";

export const ETSY_API = "https://api.etsy.com/v3/application";
export const ETSY_TOKEN_URL = "https://api.etsy.com/v3/public/oauth/token";
const REFRESH_MARGIN_MS = 60_000;
const MAX_RETRIES = 3;

export class EtsyApiError extends AppError {
  constructor(message, status, body) {
    super(message, status >= 400 && status < 600 ? status : 502);
    this.etsyStatus = status;
    this.body = body;
  }
}

export function getAppCredentials() {
  const stored = getSetting("etsy.app") || {};
  return {
    keystring: stored.keystring || readEnv("ETSY_KEYSTRING"),
    sharedSecret: stored.sharedSecret || readEnv("ETSY_SHARED_SECRET")
  };
}

export function requireAppCredentials() {
  const app = getAppCredentials();
  if (!app.keystring || !app.sharedSecret) {
    throw new AppError("Etsy uygulama anahtarları girilmedi (Keystring + Shared secret).", 409);
  }
  return app;
}

export function getTokens() {
  return getSetting("etsy.tokens");
}

export function saveTokens(data) {
  setSetting("etsy.tokens", {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000
  });
}

let refreshing = null;

async function accessToken({ force = false } = {}) {
  const tokens = getTokens();
  if (!tokens?.refreshToken) throw new AppError("Etsy mağazası bağlı değil.", 409);
  if (!force && tokens.accessToken && tokens.expiresAt - Date.now() > REFRESH_MARGIN_MS) return tokens.accessToken;

  refreshing ||= (async () => {
    const { keystring } = requireAppCredentials();
    const response = await fetch(ETSY_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "refresh_token", client_id: keystring, refresh_token: getTokens().refreshToken })
    });
    const text = await response.text();
    if (!response.ok) {
      throw new EtsyApiError(`Etsy token yenilenemedi (${response.status}). Mağazayı yeniden bağlaman gerekebilir. ${text.slice(0, 200)}`, 401, text);
    }
    saveTokens(JSON.parse(text));
    return getTokens().accessToken;
  })().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

function buildUrl(path, query) {
  const url = new URL(path.startsWith("http") ? path : `${ETSY_API}${path}`);
  for (const [key, value] of Object.entries(query || {})) {
    if (value === undefined || value === null) continue;
    for (const v of [].concat(value)) url.searchParams.append(key, String(v));
  }
  return url;
}

async function request(method, path, { query, json, form, multipart } = {}) {
  const { keystring, sharedSecret } = requireAppCredentials();
  let forceRefresh = false;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    const headers = {
      Authorization: `Bearer ${await accessToken({ force: forceRefresh })}`,
      // Etsy wants keystring:shared_secret here, not the keystring alone.
      "x-api-key": `${keystring}:${sharedSecret}`,
      Accept: "application/json"
    };
    let body;
    if (json !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(json);
    } else if (form !== undefined) {
      headers["Content-Type"] = "application/x-www-form-urlencoded";
      const params = new URLSearchParams();
      for (const [k, v] of Object.entries(form)) if (v !== undefined && v !== null) for (const item of [].concat(v)) params.append(k, String(item));
      body = params.toString();
    } else if (multipart !== undefined) {
      body = multipart;
    }

    const response = await fetch(buildUrl(path, query), { method, headers, body });

    if (response.status === 401 && !forceRefresh) {
      forceRefresh = true;
      continue;
    }
    if (response.status === 429 && attempt < MAX_RETRIES) {
      const wait = Number(response.headers.get("retry-after")) * 1000 || 1000 * 2 ** attempt;
      await new Promise((r) => setTimeout(r, Math.min(wait, 15_000)));
      continue;
    }

    const text = await response.text();
    if (!response.ok) {
      let message = text.slice(0, 400);
      try {
        message = JSON.parse(text).error || message;
      } catch {}
      throw new EtsyApiError(`Etsy ${method} ${path.replace(ETSY_API, "")} → ${response.status}: ${message}`, response.status, text);
    }
    if (!text) return null;
    return response.headers.get("content-type")?.includes("json") ? JSON.parse(text) : text;
  }
  throw new EtsyApiError("Etsy isteği tekrar denemelere rağmen başarısız.", 502);
}

export const etsy = {
  get: (path, query) => request("GET", path, { query }),
  post: (path, json) => request("POST", path, { json }),
  put: (path, json, query) => request("PUT", path, { json, query }),
  patch: (path, json) => request("PATCH", path, { json }),
  del: (path) => request("DELETE", path),
  postForm: (path, form) => request("POST", path, { form }),
  putForm: (path, form) => request("PUT", path, { form }),
  patchForm: (path, form) => request("PATCH", path, { form }),
  postMultipart: (path, formData) => request("POST", path, { multipart: formData })
};

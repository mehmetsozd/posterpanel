// Google Drive access shared by both modes: studio pushes products, publisher
// pulls them. Credentials: GOOGLE_CLIENT_ID/SECRET from .env; the refresh
// token comes from the in-app OAuth flow (stored in settings) or, as a
// fallback, GOOGLE_REFRESH_TOKEN in .env. The root folder id likewise.

import crypto from "node:crypto";
import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { google } from "googleapis";
import { PORT, readEnv } from "../../config/env.js";
import { AppError } from "../../core/errors.js";
import { deleteSetting, getSetting, setSetting } from "../../core/settings.js";

const FOLDER_MIME = "application/vnd.google-apps.folder";
const SCOPE = "https://www.googleapis.com/auth/drive";
const STATE_TTL_MS = 10 * 60 * 1000;
const pendingStates = new Map();

export const PRODUCTS_FOLDER = "products";
export const SHOP_FOLDER = "_shop";

export function redirectUri() {
  return readEnv("GOOGLE_REDIRECT_URI", `http://localhost:${PORT}/api/drive/oauth/callback`);
}

function credentials() {
  return {
    clientId: readEnv("GOOGLE_CLIENT_ID"),
    clientSecret: readEnv("GOOGLE_CLIENT_SECRET"),
    refreshToken: getSetting("google.refreshToken") || readEnv("GOOGLE_REFRESH_TOKEN"),
    rootFolderId: getSetting("google.rootFolderId") || readEnv("GOOGLE_DRIVE_ROOT_FOLDER_ID")
  };
}

export function driveStatus() {
  const c = credentials();
  return {
    hasClient: Boolean(c.clientId && c.clientSecret),
    hasToken: Boolean(c.refreshToken),
    rootFolderId: c.rootFolderId || null,
    account: getSetting("google.account"),
    configured: Boolean(c.clientId && c.clientSecret && c.refreshToken && c.rootFolderId),
    redirectUri: redirectUri()
  };
}

function oauthClient() {
  const c = credentials();
  if (!c.clientId || !c.clientSecret) throw new AppError("GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET .env'de tanımlı değil.", 500);
  return new google.auth.OAuth2(c.clientId, c.clientSecret, redirectUri());
}

// returnTo: UI origin to land on afterwards (Vite dev server or the built UI).
export function buildAuthUrl(returnTo = "") {
  for (const [state, entry] of pendingStates) if (Date.now() - entry.at > STATE_TTL_MS) pendingStates.delete(state);
  const state = crypto.randomBytes(16).toString("hex");
  pendingStates.set(state, { at: Date.now(), returnTo });
  return oauthClient().generateAuthUrl({ access_type: "offline", prompt: "consent", scope: [SCOPE], state });
}

export async function completeOAuth({ code, state }) {
  const entry = state ? pendingStates.get(state) : null;
  if (!entry) throw new AppError("OAuth oturumu geçersiz ya da süresi dolmuş. Tekrar dene.", 400);
  pendingStates.delete(state);
  const client = oauthClient();
  const { tokens } = await client.getToken(code);
  if (!tokens.refresh_token) {
    throw new AppError("Google refresh token döndürmedi. https://myaccount.google.com/permissions adresinden uygulama erişimini kaldırıp tekrar dene.", 502);
  }
  setSetting("google.refreshToken", tokens.refresh_token);
  await refreshAccountInfo();
  return entry.returnTo;
}

export function disconnect() {
  deleteSetting("google.refreshToken");
  deleteSetting("google.account");
}

export function setRootFolder(folderId) {
  const id = String(folderId || "").trim().replace(/^.*\/folders\//, "").replace(/[?#].*$/, "");
  if (!/^[A-Za-z0-9_-]{10,}$/.test(id)) throw new AppError("Geçersiz Drive klasör ID'si.", 422);
  setSetting("google.rootFolderId", id);
  return id;
}

export function driveClient() {
  const c = credentials();
  if (!c.refreshToken) throw new AppError("Google Drive bağlı değil.", 409);
  const client = oauthClient();
  client.setCredentials({ refresh_token: c.refreshToken });
  return google.drive({ version: "v3", auth: client });
}

export function rootFolderId() {
  const id = credentials().rootFolderId;
  if (!id) throw new AppError("Drive kök klasörü ayarlanmadı.", 409);
  return id;
}

export async function refreshAccountInfo() {
  const drive = driveClient();
  const { data } = await drive.about.get({ fields: "user(emailAddress,displayName)" });
  const account = { email: data.user?.emailAddress || null, name: data.user?.displayName || null };
  setSetting("google.account", account);
  let root = null;
  const rootId = credentials().rootFolderId;
  if (rootId) {
    const res = await drive.files.get({ fileId: rootId, fields: "id,name,mimeType,trashed", supportsAllDrives: true });
    if (res.data.mimeType !== FOLDER_MIME || res.data.trashed) throw new AppError("Kök klasör ID'si bir klasörü göstermiyor.", 422);
    root = { id: res.data.id, name: res.data.name };
  }
  return { account, root };
}

function q(value) {
  return String(value).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

export async function findChild(drive, parentId, name, mimeType = null) {
  const filters = [`'${q(parentId)}' in parents`, `name = '${q(name)}'`, "trashed = false"];
  if (mimeType) filters.push(`mimeType = '${q(mimeType)}'`);
  const { data } = await drive.files.list({
    q: filters.join(" and "),
    fields: "files(id,name,mimeType,md5Checksum,size,modifiedTime)",
    pageSize: 1,
    supportsAllDrives: true,
    includeItemsFromAllDrives: true
  });
  return data.files?.[0] || null;
}

export async function ensureFolder(drive, parentId, name) {
  const existing = await findChild(drive, parentId, name, FOLDER_MIME);
  if (existing) return existing.id;
  const { data } = await drive.files.create({
    requestBody: { name, mimeType: FOLDER_MIME, parents: [parentId] },
    fields: "id",
    supportsAllDrives: true
  });
  return data.id;
}

export async function listChildren(drive, parentId) {
  const files = [];
  let pageToken;
  do {
    const { data } = await drive.files.list({
      q: `'${q(parentId)}' in parents and trashed = false`,
      fields: "nextPageToken, files(id,name,mimeType,md5Checksum,size,modifiedTime)",
      pageSize: 1000,
      pageToken,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true
    });
    files.push(...(data.files || []));
    pageToken = data.nextPageToken;
  } while (pageToken);
  return files;
}

// Free-form Drive search (paged), e.g. all manifest.json files at once.
export async function queryFiles(drive, query, fields = "id,name,parents,modifiedTime,mimeType") {
  const files = [];
  let pageToken;
  do {
    const { data } = await drive.files.list({
      q: query,
      fields: `nextPageToken, files(${fields})`,
      pageSize: 1000,
      pageToken,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true
    });
    files.push(...(data.files || []));
    pageToken = data.nextPageToken;
  } while (pageToken);
  return files;
}

export const FOLDER_MIME_TYPE = FOLDER_MIME;

// Recursively lists a folder as { "sub/dir/file.jpg": driveFile }.
export async function listTree(drive, folderId, prefix = "") {
  const out = {};
  for (const item of await listChildren(drive, folderId)) {
    const relative = prefix ? `${prefix}/${item.name}` : item.name;
    if (item.mimeType === FOLDER_MIME) Object.assign(out, await listTree(drive, item.id, relative));
    else out[relative] = item;
  }
  return out;
}

const MIME = { ".jpg": "image/jpeg", ".pdf": "application/pdf", ".mp4": "video/mp4", ".json": "application/json" };

export async function uploadFile(drive, parentId, absolutePath, name, existingId = null) {
  const mimeType = MIME[path.extname(name).toLowerCase()] || "application/octet-stream";
  const media = { mimeType, body: createReadStream(absolutePath) };
  if (existingId) {
    const { data } = await drive.files.update({ fileId: existingId, media, fields: "id,md5Checksum,modifiedTime", supportsAllDrives: true });
    return data;
  }
  const { data } = await drive.files.create({
    requestBody: { name, parents: [parentId], mimeType },
    media,
    fields: "id,md5Checksum,modifiedTime",
    supportsAllDrives: true
  });
  return data;
}

export async function uploadJson(drive, parentId, name, value, existingId = null) {
  const tmp = path.join(await fs.mkdtemp(path.join(os.tmpdir(), "drive-")), name);
  try {
    await fs.writeFile(tmp, JSON.stringify(value, null, 2));
    return await uploadFile(drive, parentId, tmp, name, existingId);
  } finally {
    await fs.rm(path.dirname(tmp), { recursive: true, force: true });
  }
}

// "Anyone with the link can view" — used for the digital-download folder.
export async function shareWithLink(drive, fileId) {
  try {
    await drive.permissions.create({ fileId, requestBody: { role: "reader", type: "anyone" }, fields: "id", supportsAllDrives: true });
  } catch (error) {
    if (!/already exists/i.test(driveErrorMessage(error))) throw error;
  }
  return `https://drive.google.com/drive/folders/${fileId}?usp=sharing`;
}

export async function downloadJson(drive, fileId) {
  const { data } = await drive.files.get({ fileId, alt: "media", supportsAllDrives: true }, { responseType: "text" });
  return typeof data === "string" ? JSON.parse(data) : data;
}

export async function downloadFile(drive, fileId, targetPath) {
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  const { data } = await drive.files.get({ fileId, alt: "media", supportsAllDrives: true }, { responseType: "arraybuffer" });
  const tmp = `${targetPath}.part`;
  await fs.writeFile(tmp, Buffer.from(data));
  await fs.rename(tmp, targetPath);
  return targetPath;
}

export async function trashFile(drive, fileId) {
  await drive.files.update({ fileId, requestBody: { trashed: true }, supportsAllDrives: true });
}

export function folderUrl(id) {
  return `https://drive.google.com/drive/folders/${id}`;
}

export function driveErrorMessage(error) {
  return error?.response?.data?.error?.message || error?.message || "Google Drive hatası.";
}

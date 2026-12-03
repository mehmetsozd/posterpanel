import fs from "node:fs/promises";
import path from "node:path";
import { Router } from "express";
import multer from "multer";
import { workspaceDir } from "../../config/paths.js";
import { AppError } from "../../core/errors.js";
import { orientationOf, readImageInfo } from "../../core/images.js";
import { cancelJob, listJobs } from "../../core/jobQueue.js";
import {
  MAX_MOCKUPS,
  MULTI_SET_SIZE,
  addArtworks,
  createProduct,
  deleteProduct,
  generateCode,
  getProduct,
  listProducts,
  nextArtworkPosition,
  productCounts,
  removeSet,
  saveContent,
  setArchived,
  setArtworkSets,
  setBestSeller,
  setProductMockups,
  setVideos,
  updateProduct
} from "./products.js";
import { JOB_STAGES, advanceAutopilot, enqueueStage, setSkip } from "./stages.js";
import { libraryThumb, librarySummary, listLibrary, listVideoStyles, setLibraryPref } from "./library.js";
import { readShopMeta } from "./shopMeta.js";
import { aiSettings, saveAiSettings } from "./ai/contentAi.js";
import { makeThumb } from "./thumbs.js";
import { batchFromSelection, createBatch, getBatch, listBatches, pauseBatch, startBatch } from "./batches.js";
import { deliveryMessage, saveDeliveryMessage, studioOverview } from "./overview.js";
import { syncPublishStatus } from "./publishStatus.js";
import { remixRoutes } from "./remix/routes.js";
import { ensureProductDirs, productDir, productPath, removeProductDir } from "./workspace.js";

const SET_SIZES = [1, 2, 3];
const incomingDir = path.join(workspaceDir, "_incoming");
const upload = multer({
  dest: incomingDir,
  limits: { fileSize: 400 * 1024 * 1024, files: 120 }
});

export const studioRoutes = Router();

studioRoutes.use("/remix", remixRoutes);

// ── Dashboard ───────────────────────────────────────────────────────────────

studioRoutes.get("/overview", (_req, res) => res.json(studioOverview()));

// Reads the publisher's publish.json files from Drive (never Etsy itself).
studioRoutes.post("/publish-status/sync", async (req, res) => {
  res.json(await syncPublishStatus({ force: Boolean(req.body?.force) }));
});

studioRoutes.get("/delivery-message", (_req, res) => res.json(deliveryMessage()));
studioRoutes.put("/delivery-message", (req, res) => res.json(saveDeliveryMessage(req.body || {})));

// ── Automation batches ──────────────────────────────────────────────────────

studioRoutes.get("/batches", (req, res) => res.json({ batches: listBatches({ limit: req.query.limit }) }));

// { codes: [] } → a new batch from products that already exist.
studioRoutes.post("/batches", (req, res) => {
  res.status(201).json(getBatch(batchFromSelection(req.body?.codes)));
});

studioRoutes.get("/batches/:id", (req, res) => res.json(getBatch(req.params.id)));
studioRoutes.post("/batches/:id/start", (req, res) => res.json(startBatch(req.params.id)));
studioRoutes.post("/batches/:id/pause", (req, res) => res.json(pauseBatch(req.params.id)));

// ── Products ────────────────────────────────────────────────────────────────

studioRoutes.get("/products", (req, res) => {
  res.json({ products: listProducts({ view: req.query.view || "active", q: req.query.q }), counts: productCounts() });
});

studioRoutes.get("/products/:code", (req, res) => {
  res.json({ product: getProduct(req.params.code) });
});

// Files arrive in the order the operator arranged them. setSize=1 → one product
// per file; otherwise consecutive groups of setSize become one set each.
// kind=multi → ONE product: "files" are the set images (consecutive threes form
// sets 1, 2, …) and "ready" are finished listing images used as-is.
studioRoutes.post("/products", upload.fields([{ name: "files" }, { name: "ready" }]), async (req, res) => {
  const files = req.files?.files || [];
  const ready = req.files?.ready || [];
  const cleanup = () => Promise.allSettled([...files, ...ready].map((f) => fs.rm(f.path, { force: true })));
  try {
    if (req.body.kind === "multi") {
      res.status(201).json({ products: [await createMultiProduct(files, ready)] });
      return;
    }
    const setSize = Number(req.body.setSize || 1);
    if (!SET_SIZES.includes(setSize)) throw new AppError("Set boyutu 1, 2 ya da 3 olmalı.", 422);
    if (!files.length) throw new AppError("En az bir görsel gerekli.", 422);
    if (files.length % setSize !== 0) {
      throw new AppError(`${files.length} dosya ${setSize}'li setlere bölünemiyor.`, 422);
    }

    const infos = [];
    for (const file of files) {
      const head = await readHead(file.path);
      const info = readImageInfo(head);
      infos.push({ file, ...info, orientation: orientationOf(info.width, info.height) });
    }

    // Every upload is one automation batch; the wizard picks it up from here.
    const batchId = createBatch({ source: "upload" });
    const skipVideo = req.body.skipVideo === "1";
    const skipUpscale = req.body.skipUpscale === "1";
    const created = [];
    for (let i = 0; i < infos.length; i += setSize) {
      const group = infos.slice(i, i + setSize);
      const orientation = group[0].orientation;
      if (group.some((g) => g.orientation !== orientation)) {
        throw new AppError(`Set ${i / setSize + 1}: parçaların yönü farklı (${group.map((g) => g.orientation).join(", ")}).`, 422);
      }
      const code = generateCode();
      await ensureProductDirs(code);
      const artworks = [];
      for (let p = 0; p < group.length; p++) {
        // Original file names are dropped on purpose — they never leave the browser.
        const relative = path.join("source", `${p + 1}.${group[p].format}`);
        await fs.rename(group[p].file.path, productPath(code, relative));
        await makeThumb(productPath(code, relative), productPath(code, "thumbs", `art-${p + 1}.jpg`), 720);
        artworks.push({ sourceFile: relative, width: group[p].width, height: group[p].height });
      }
      createProduct({ code, setSize, orientation, artworks, batchId });
      if (skipVideo) setSkip(code, "video", true);
      if (skipUpscale) setSkip(code, "upscale", true);
      created.push(getProduct(code));
    }
    res.status(201).json({ products: created, batchId });
  } finally {
    await cleanup();
  }
});

// Reads and checks multi-product uploads: set images (PNG/JPG, one
// orientation, in threes) and ready images (PNG/JPG, any shape).
async function describeMultiUploads(files, ready, { orientation, requireArt }) {
  if (requireArt && !files.length) throw new AppError("Set görselleri gerekli.", 422);
  if (!files.length && !ready.length) throw new AppError("Görsel seçilmedi.", 422);
  if (files.length % MULTI_SET_SIZE !== 0) {
    throw new AppError(`${files.length} set görseli ${MULTI_SET_SIZE}'erli setlere bölünemiyor.`, 422);
  }
  const describe = async (file) => {
    const info = readImageInfo(await readHead(file.path));
    if (!["png", "jpg"].includes(info.format)) throw new AppError("Çoklu set ürünlerinde sadece PNG ve JPG kabul ediliyor.", 422);
    return { file, ...info, orientation: orientationOf(info.width, info.height) };
  };
  const art = [];
  for (const file of files) art.push(await describe(file));
  const extras = [];
  for (const file of ready) extras.push(await describe(file));
  const wanted = orientation || art[0]?.orientation;
  const odd = art.findIndex((a) => a.orientation !== wanted);
  if (odd >= 0) throw new AppError(`Set görsellerinin yönü ${wanted} olmalı (görsel ${odd + 1}: ${art[odd].orientation}).`, 422);
  return { orientation: wanted, items: [...art.map((a) => ({ ...a, role: "art" })), ...extras.map((a) => ({ ...a, role: "ready" }))] };
}

// Moves uploads into the product workspace from `startPosition` on (original
// names are dropped) and makes their UI thumbnails.
async function storeMultiImages(code, items, startPosition) {
  const stored = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const position = startPosition + i;
    const relative = path.join(item.role === "ready" ? "ready" : "source", `${position}.${item.format}`);
    await fs.mkdir(path.dirname(productPath(code, relative)), { recursive: true });
    await fs.rename(item.file.path, productPath(code, relative));
    await makeThumb(productPath(code, relative), productPath(code, "thumbs", `art-${position}.jpg`), 720);
    stored.push({ sourceFile: relative, width: item.width, height: item.height, role: item.role });
  }
  return stored;
}

async function createMultiProduct(files, ready) {
  const { orientation, items } = await describeMultiUploads(files, ready, { requireArt: true });
  const code = generateCode();
  await ensureProductDirs(code);
  const stored = await storeMultiImages(code, items, 1);
  let art = 0;
  const artworks = stored.map((a) => (a.role === "art" ? { ...a, setIndex: Math.floor(art++ / MULTI_SET_SIZE) + 1 } : { ...a, setIndex: null }));
  return createProduct({ code, kind: "multi", setSize: MULTI_SET_SIZE, orientation, artworks });
}

// Multi products: new sets (images in threes) and/or ready images after creation.
studioRoutes.post("/products/:code/images", upload.fields([{ name: "files" }, { name: "ready" }]), async (req, res) => {
  const files = req.files?.files || [];
  const ready = req.files?.ready || [];
  try {
    const product = getProduct(req.params.code);
    if (product.kind !== "multi") throw new AppError("Görsel ekleme sadece çoklu set ürünlerinde var.", 400);
    const { items } = await describeMultiUploads(files, ready, { orientation: product.orientation, requireArt: false });
    const stored = await storeMultiImages(product.code, items, nextArtworkPosition(product.code));
    const updated = addArtworks(product.code, stored);
    advanceAutopilot(updated.code);
    res.status(201).json({ product: getProduct(updated.code) });
  } finally {
    await Promise.allSettled([...files, ...ready].map((f) => fs.rm(f.path, { force: true })));
  }
});

studioRoutes.delete("/products/:code/sets/:index", async (req, res) => {
  const { product, files } = removeSet(req.params.code, req.params.index);
  await Promise.allSettled(files.map((f) => fs.rm(productPath(product.code, f), { force: true })));
  res.json({ product });
});

studioRoutes.put("/products/:code/sets", (req, res) => {
  res.json({ product: setArtworkSets(req.params.code, req.body?.assignments) });
});

studioRoutes.put("/products/:code/videos", (req, res) => {
  const product = setVideos(req.params.code, req.body?.videos);
  advanceAutopilot(product.code);
  res.json({ product: getProduct(product.code) });
});

studioRoutes.patch("/products/:code", (req, res) => {
  const { label, videoStyle } = req.body || {};
  res.json({ product: updateProduct(req.params.code, { label, videoStyle }) });
});

studioRoutes.post("/products/:code/skip/:stage", (req, res) => {
  res.json({ product: setSkip(req.params.code, req.params.stage, Boolean(req.body?.skip)) });
});

studioRoutes.post("/products/:code/stages/:stage/run", (req, res) => {
  res.status(202).json({ product: enqueueStage(req.params.code, req.params.stage, { force: Boolean(req.body?.force) }) });
});

studioRoutes.post("/products/:code/autopilot", (req, res) => {
  const product = updateProduct(req.params.code, { autopilot: Boolean(req.body?.on) });
  if (product.autopilot) advanceAutopilot(product.code);
  res.json({ product: getProduct(product.code) });
});

studioRoutes.put("/products/:code/mockups", (req, res) => {
  const product = setProductMockups(req.params.code, req.body?.items || req.body?.mockupIds || []);
  advanceAutopilot(product.code);
  res.json({ product: getProduct(product.code) });
});

// Random pick from this shop's enabled mockups (favourites first). Varying the
// scenes per product also avoids every listing looking like the main shop's.
studioRoutes.post("/products/:code/mockups/random", (req, res) => {
  const product = getProduct(req.params.code);
  if (product.kind === "multi") throw new AppError("Çoklu set ürünlerinde mockup'ları set set seç.", 400);
  const count = Math.min(Math.max(Number(req.body?.count) || 8, 1), MAX_MOCKUPS);
  const pool = listLibrary({ orientation: product.orientation, setSize: product.setSize, onlyEnabled: true });
  if (!pool.length) throw new AppError("Bu yön/set için etkin mockup yok.", 409);
  const shuffle = (list) => list.map((v) => [Math.random(), v]).sort((a, b) => a[0] - b[0]).map(([, v]) => v);
  const ordered = [...shuffle(pool.filter((m) => m.favorite)), ...shuffle(pool.filter((m) => !m.favorite))];
  const updated = setProductMockups(product.code, ordered.slice(0, count).map((m) => m.id));
  advanceAutopilot(product.code);
  res.json({ product: getProduct(updated.code) });
});

// Wizard step for one product: listing mockups in order plus, for sets and
// square prints, the video template. One call so "next" is a single round trip.
studioRoutes.put("/products/:code/setup", (req, res) => {
  const code = req.params.code;
  const { mockupIds, videoStyle, skipVideo } = req.body || {};
  if (skipVideo !== undefined && Boolean(skipVideo) !== getProduct(code).skipVideo) setSkip(code, "video", Boolean(skipVideo));
  if (videoStyle !== undefined) updateProduct(code, { videoStyle });
  if (mockupIds !== undefined) setProductMockups(code, mockupIds);
  advanceAutopilot(code);
  res.json({ product: getProduct(code) });
});

studioRoutes.post("/products/:code/best-seller", (req, res) => {
  res.json({ product: setBestSeller(req.params.code, req.body?.on !== false) });
});

studioRoutes.put("/products/:code/content", (req, res) => {
  const product = saveContent(req.params.code, req.body || {});
  advanceAutopilot(product.code);
  res.json({ product: getProduct(product.code) });
});

studioRoutes.post("/products/:code/archive", (req, res) => {
  res.json({ product: setArchived(req.params.code, true) });
});

studioRoutes.post("/products/:code/unarchive", (req, res) => {
  res.json({ product: setArchived(req.params.code, false) });
});

studioRoutes.delete("/products/:code", async (req, res) => {
  const code = req.params.code;
  getProduct(code);
  const active = listJobs({ status: "running", subjectType: "product", subjectId: code });
  if (active.length) throw new AppError("Bu ürün için çalışan bir iş var; bitmesini bekle.", 409);
  for (const job of listJobs({ status: "queued", subjectType: "product", subjectId: code })) cancelJob(job.id);
  deleteProduct(code);
  await removeProductDir(code);
  res.status(204).end();
});

// Bulk: { codes: [], action: "stage:<name>" | "autopilot" | "archive" | "unarchive" | "bestseller" }
studioRoutes.post("/bulk", (req, res) => {
  const { codes = [], action = "" } = req.body || {};
  const results = [];
  for (const code of [...new Set(codes)]) {
    try {
      if (action.startsWith("stage:")) {
        const stage = action.slice(6);
        if (!JOB_STAGES.includes(stage)) throw new AppError("Geçersiz aşama.", 400);
        enqueueStage(code, stage);
      } else if (action === "autopilot") {
        updateProduct(code, { autopilot: true });
        advanceAutopilot(code);
      } else if (action === "archive") {
        setArchived(code, true);
      } else if (action === "unarchive") {
        setArchived(code, false);
      } else if (action === "bestseller") {
        setBestSeller(code, true);
      } else {
        throw new AppError("Geçersiz toplu işlem.", 400);
      }
      results.push({ code, ok: true });
    } catch (error) {
      results.push({ code, ok: false, error: error.message });
    }
  }
  res.json({ results });
});

// ── Library ─────────────────────────────────────────────────────────────────

studioRoutes.get("/library", (req, res) => {
  const { orientation, setSize, onlyEnabled } = req.query;
  res.json({ mockups: listLibrary({ orientation, setSize, onlyEnabled: onlyEnabled === "1" }), summary: librarySummary() });
});

studioRoutes.patch("/library/:id", (req, res) => {
  res.json({ mockup: setLibraryPref(req.params.id, req.body || {}) });
});

studioRoutes.get("/library/:id/thumb", async (req, res) => {
  res.set("Cache-Control", "private, max-age=86400");
  res.sendFile(await libraryThumb(req.params.id));
});

studioRoutes.get("/video-styles", async (req, res) => {
  const styles = await listVideoStyles(Number(req.query.setSize || 1), req.query.orientation);
  res.json({ styles: styles.map((s) => ({ id: s.id })) });
});

studioRoutes.get("/ai", async (_req, res) => {
  res.json(await aiSettings());
});

studioRoutes.put("/ai", async (req, res) => {
  const { model, rules, resetRules } = req.body || {};
  res.json(await saveAiSettings({ model, rules, resetRules: Boolean(resetRules) }));
});

studioRoutes.get("/shop-meta", async (_req, res) => {
  res.json(await readShopMeta());
});

// ── Workspace files (UI previews) ───────────────────────────────────────────

studioRoutes.get("/files/:code/{*rest}", (req, res) => {
  const base = productDir(req.params.code);
  const rest = [].concat(req.params.rest || []).join("/");
  const absolute = path.resolve(base, rest);
  if (!absolute.startsWith(base + path.sep)) throw new AppError("Geçersiz yol.", 400);
  res.set("Cache-Control", "private, max-age=3600");
  res.sendFile(absolute, (error) => {
    if (error && !res.headersSent) res.status(404).json({ message: "Dosya yok." });
  });
});

async function readHead(filePath) {
  const handle = await fs.open(filePath, "r");
  try {
    const buffer = Buffer.alloc(4 * 1024 * 1024);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

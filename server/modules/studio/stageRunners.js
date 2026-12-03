// Photoshop-lane stage runners. Each returns the stage meta stored on success.
// Every deliverable Photoshop writes (exports, mockups, video) is scrubbed in
// place right after it is produced, so nothing with Adobe/Mac metadata sits
// around waiting to be copied into the outbox.

import fs from "node:fs/promises";
import path from "node:path";
import { scrubFile } from "../../core/traceScrub.js";
import { photoshop } from "./config.js";
import { MULTI_PIECE_VIDEO_LAYERS, getMockup, listVideoStyles, resolveVideoTemplate } from "./library.js";
import { assertPhotoshopAvailable, runJsx } from "./photoshop/bridge.js";
import { exportJsx, mockupJsx, upscaleJsx, videoJsx } from "./photoshop/jsx.js";
import { buildPrintPdf } from "./printPdf.js";
import { MULTI_SET_SIZE, listArtImages, listArtworks, listProductMockups, setArtworkUpscaled, setMockupStatus, setsOf } from "./products.js";
import { exportFileNames, ratiosFor } from "./ratios.js";
import { makeThumb } from "./thumbs.js";
import { productPath, resetDir } from "./workspace.js";

const VIDEO_EXTENSIONS = new Set([".mp4", ".mov"]);
const VIDEO_WAIT_MS = 10 * 60 * 1000;

async function ensureFile(filePath, message) {
  try {
    await fs.access(filePath);
  } catch {
    throw new Error(message);
  }
}

// Artwork files Photoshop should work from: upscaled if available, else source.
// Multi products never upscale: their images are used exactly as uploaded.
function artworkInputs(product) {
  return listArtImages(product.code).map((a) => {
    const relative = product.skipUpscale || !a.upscaled_file ? a.source_file : a.upscaled_file;
    if (!product.skipUpscale && !a.upscaled_file) throw new Error(`Parça ${a.position} için upscale çıktısı yok.`);
    return { position: a.position, path: productPath(product.code, relative) };
  });
}

export async function runUpscale(ctx, product) {
  await assertPhotoshopAvailable();
  const artworks = listArtworks(product.code);
  await resetDir(product.code, "upscaled");
  for (let i = 0; i < artworks.length; i++) {
    const art = artworks[i];
    ctx.throwIfCancelled();
    ctx.progress(i / artworks.length, `Parça ${art.position}/${artworks.length} büyütülüyor`);
    const relative = path.join("upscaled", `${art.position}.jpg`);
    const outputPath = productPath(product.code, relative);
    await runJsx({
      tempDir: productPath(product.code, "temp"),
      name: `upscale-${art.position}`,
      body: upscaleJsx({
        inputPath: productPath(product.code, art.source_file),
        outputPath,
        actionSet: photoshop.actionSet,
        actionName: photoshop.upscaleAction
      })
    });
    await ensureFile(outputPath, `Photoshop parça ${art.position} için upscale dosyası üretmedi.`);
    // Intermediate file, never leaves the Mac: scrubbed later at export time.
    setArtworkUpscaled(product.code, art.position, relative);
  }
  return { pieces: artworks.length };
}

export async function runExport(ctx, product) {
  await assertPhotoshopAvailable();
  const inputs = artworkInputs(product);
  const ratios = ratiosFor(product.orientation);
  const exportsDir = await resetDir(product.code, "exports");
  const steps = inputs.length * 2;
  let step = 0;

  for (const input of inputs) {
    ctx.throwIfCancelled();
    ctx.progress(step++ / steps, `Parça ${input.position}: ${ratios.length} oran Photoshop'ta hazırlanıyor`);
    const names = exportFileNames(input.position);
    const targets = ratios.map((r) => ({ ...r, jpgPath: path.join(exportsDir, r.folder, names.jpg), pdfPath: path.join(exportsDir, r.folder, names.pdf) }));
    for (const t of targets) await fs.mkdir(path.dirname(t.jpgPath), { recursive: true });

    await runJsx({ tempDir: productPath(product.code, "temp"), name: `export-${input.position}`, body: exportJsx({ sourcePath: input.path, targets }) });

    ctx.progress(step++ / steps, `Parça ${input.position}: temizleniyor ve PDF üretiliyor`);
    for (const t of targets) {
      await ensureFile(t.jpgPath, `${t.key} oranı için JPG üretilmedi (parça ${input.position}).`);
      await scrubFile(t.jpgPath, t.jpgPath);
      // PDF wraps the already-clean JPEG bytes verbatim (DCTDecode).
      await buildPrintPdf([t.jpgPath], t.pdfPath);
    }
  }
  return { ratios: ratios.map((r) => r.key), pieces: inputs.length };
}

function mockupLayers(mockup, setSize) {
  if (setSize === 1) return [(mockup.smartObjectName || "ARTWORK").trim() || "ARTWORK"];
  const parts = String(mockup.smartObjectName || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (parts.length !== setSize) {
    throw new Error(`"${mockup.name}" ${setSize} smart object adı bekliyor, ${parts.length} bulundu.`);
  }
  return parts;
}

// Which artwork files a listing-image row fills its mockup with.
function mockupInputs(product, row, inputs) {
  const [kind, arg] = row.target.split(":");
  const n = Number(arg);
  if (kind === "all") return { inputs, setSize: product.setSize };
  if (kind === "art") {
    const input = inputs.find((i) => i.position === n);
    if (!input) throw new Error(`Görsel ${n} bulunamadı.`);
    return { inputs: [input], setSize: 1 };
  }
  if (kind === "set") {
    const positions = (setsOf(product.code).get(n) || []).map((a) => a.position);
    if (positions.length !== MULTI_SET_SIZE) throw new Error(`Set ${n} içinde ${MULTI_SET_SIZE} görsel yok.`);
    return { inputs: positions.map((p) => inputs.find((i) => i.position === p)), setSize: MULTI_SET_SIZE };
  }
  throw new Error(`Geçersiz hedef: ${row.target}`);
}

export async function runMockups(ctx, product) {
  await assertPhotoshopAvailable();
  const inputs = artworkInputs(product);
  // Ready images (no mockup) are already final.
  const rows = listProductMockups(product.code).filter((m) => m.mockup_id != null && (ctx.payload.force || m.status !== "done"));
  const failures = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    ctx.throwIfCancelled();
    const mockup = getMockup(row.mockup_id);
    ctx.progress(i / rows.length, `${i + 1}/${rows.length} · ${mockup?.name || row.mockup_id}`);
    setMockupStatus(product.code, row.id, "running");
    try {
      if (!mockup) throw new Error("Mockup kütüphanede bulunamadı.");
      await ensureFile(mockup.psdPath, "Mockup PSD dosyası bulunamadı.");
      const target = mockupInputs(product, row, inputs);
      const layers = mockupLayers(mockup, target.setSize);
      const relative = path.join("mockups", `m${row.id}.jpg`);
      const outputPath = productPath(product.code, relative);
      await runJsx({
        tempDir: productPath(product.code, "temp"),
        name: `mockup-${row.id}`,
        body: mockupJsx({ psdPath: mockup.psdPath, outputPath, pairs: target.inputs.map((input, idx) => ({ artwork: input.path, layer: layers[idx] })) })
      });
      await ensureFile(outputPath, "Mockup render dosyası üretilmedi.");
      await scrubFile(outputPath, outputPath);
      await makeThumb(outputPath, productPath(product.code, "thumbs", `mockup-m${row.id}.jpg`), 720);
      setMockupStatus(product.code, row.id, "done", { file: relative });
    } catch (error) {
      failures.push(mockup?.name || String(row.mockup_id));
      setMockupStatus(product.code, row.id, "failed", { error: error.message });
    }
  }

  const total = listProductMockups(product.code).length;
  if (failures.length) throw new Error(`${failures.length}/${rows.length} mockup başarısız: ${failures.join(", ")}`);
  return { rendered: rows.length, total };
}

async function listVideoFiles(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  const files = [];
  for (const e of entries) {
    if (!e.isFile() || !VIDEO_EXTENSIONS.has(path.extname(e.name).toLowerCase())) continue;
    const full = path.join(dir, e.name);
    const stat = await fs.stat(full);
    files.push({ path: full, mtimeMs: stat.mtimeMs, size: stat.size });
  }
  return files;
}

async function waitForNewVideo(dir, before, ctx) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < VIDEO_WAIT_MS) {
    const fresh = (await listVideoFiles(dir))
      .filter((f) => !before.has(f.path) || f.mtimeMs > before.get(f.path))
      .sort((a, b) => b.mtimeMs - a.mtimeMs)[0];
    if (fresh && fresh.size > 0) {
      await new Promise((r) => setTimeout(r, 1500));
      const again = await fs.stat(fresh.path).catch(() => null);
      if (again && again.size === fresh.size) return fresh.path;
    }
    ctx.progress(0.6, "Video render ediliyor (Photoshop)");
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`Video action ${photoshop.videoOutputDir} klasörüne dosya yazmadı.`);
}

// One Photoshop video render: fill the template, run the video action, wait
// for the file, scrub it into video/<name>.
async function renderVideo(ctx, product, { template, inputs, name, videoDir }) {
  await ensureFile(template.psdPath, `Video PSD bulunamadı: ${template.psdPath}`);
  if (template.layers.length !== inputs.length) {
    throw new Error(`Video şablonu ${template.layers.length} parça bekliyor, ${inputs.length} parça verildi.`);
  }
  await fs.mkdir(photoshop.videoOutputDir, { recursive: true });
  const before = new Map((await listVideoFiles(photoshop.videoOutputDir)).map((f) => [f.path, f.mtimeMs]));

  await runJsx({
    tempDir: productPath(product.code, "temp"),
    name: `video-${name}`,
    body: videoJsx({
      psdPath: template.psdPath,
      pairs: inputs.map((input, i) => ({ artwork: input.path, layer: template.layers[i] })),
      actionSet: photoshop.videoActionSet,
      actionName: photoshop.videoAction
    })
  });

  const rendered = await waitForNewVideo(photoshop.videoOutputDir, before, ctx);
  const rawPath = path.join(videoDir, `raw-${name}${path.extname(rendered).toLowerCase()}`);
  await fs.copyFile(rendered, rawPath);
  await fs.rm(rendered, { force: true });

  const finalPath = path.join(videoDir, `${name}.mp4`);
  await scrubFile(rawPath, finalPath);
  await fs.rm(rawPath, { force: true });
  return (await fs.stat(finalPath)).size;
}

export async function runVideo(ctx, product) {
  await assertPhotoshopAvailable();
  const inputs = artworkInputs(product);
  const videoDir = await resetDir(product.code, "video");

  if (product.kind === "multi") {
    const styles = await listVideoStyles(MULTI_SET_SIZE, product.orientation);
    const sets = setsOf(product.code);
    const videos = [];
    for (let i = 0; i < product.videos.length; i++) {
      ctx.throwIfCancelled();
      const { setIndex, style } = product.videos[i];
      const file = styles.find((s) => s.id === style)?.file;
      if (!file) throw new Error(`Video stili bulunamadı: ${style}`);
      const positions = (sets.get(setIndex) || []).map((a) => a.position);
      ctx.progress((i + 0.1) / product.videos.length, `Video ${i + 1}/${product.videos.length} · Set ${setIndex} · ${style}`);
      const bytes = await renderVideo(ctx, product, {
        template: { psdPath: file, layers: MULTI_PIECE_VIDEO_LAYERS[MULTI_SET_SIZE] },
        inputs: positions.map((p) => inputs.find((x) => x.position === p)),
        name: `video-${i + 1}`,
        videoDir
      });
      videos.push({ setIndex, style, bytes });
    }
    return { videos, bytes: videos.reduce((sum, v) => sum + v.bytes, 0) };
  }

  const template = await resolveVideoTemplate(product);
  ctx.progress(0.1, "Smart object'ler dolduruluyor");
  const bytes = await renderVideo(ctx, product, { template, inputs, name: "video", videoDir });
  return { bytes };
}

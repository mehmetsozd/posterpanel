// Audit stage: assembles outbox/ (exactly what goes to Drive, with neutral
// names), writes manifest.json, then independently audits every file. Drive
// push refuses to run unless this stage is done.

import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { auditFile, scrubFile } from "../../core/traceScrub.js";
import { readImageInfo } from "../../core/images.js";
import { getContent, listProductMockups, setsOf } from "./products.js";
import { exportFileNames, ratiosFor } from "./ratios.js";
import { productPath, resetDir } from "./workspace.js";

export const MANIFEST_SCHEMA = 1;

export function priceKeyOf(product) {
  if (product.setSize > 1) return String(product.setSize);
  return product.orientation === "square" ? "square" : "1";
}

async function describeFile(absolute, relative) {
  const buffer = await fs.readFile(absolute);
  const entry = { file: relative, bytes: buffer.length, sha256: crypto.createHash("sha256").update(buffer).digest("hex") };
  if (relative.endsWith(".jpg") || relative.endsWith(".png")) {
    const { width, height } = readImageInfo(buffer);
    Object.assign(entry, { width, height });
  }
  return entry;
}

export async function runAudit(ctx, product) {
  const code = product.code;
  const outbox = await resetDir(code, "outbox");

  // 1. Listing images in the operator's chosen order: 01.jpg, 02.png …
  //    (ready images of multi products keep their own format).
  ctx.progress(0.05, "Listing görselleri hazırlanıyor");
  const mockups = listProductMockups(code).filter((m) => m.status === "done" && m.rendered_file);
  const images = [];
  for (let i = 0; i < mockups.length; i++) {
    const ext = path.extname(mockups[i].rendered_file).toLowerCase() === ".png" ? "png" : "jpg";
    const relative = `listing/${String(i + 1).padStart(2, "0")}.${ext}`;
    // Re-scrub while copying: idempotent, and guarantees the outbox copy is
    // clean even if a workspace file was touched by something else.
    await scrubFile(productPath(code, mockups[i].rendered_file), path.join(outbox, relative));
    images.push(await describeFile(path.join(outbox, relative), relative));
  }

  // 2. Video(s): one for standard products, up to two for multi products.
  const videos = [];
  if (!product.skipVideo) {
    ctx.progress(0.2, "Video kopyalanıyor");
    await fs.mkdir(path.join(outbox, "listing"), { recursive: true });
    const sources = product.kind === "multi" ? product.videos.map((_, i) => `video-${i + 1}.mp4`) : ["video.mp4"];
    for (let i = 0; i < sources.length; i++) {
      const relative = i === 0 ? "listing/video.mp4" : `listing/video-${i + 1}.mp4`;
      await fs.copyFile(productPath(code, "video", sources[i]), path.join(outbox, relative));
      videos.push(await describeFile(path.join(outbox, relative), relative));
    }
  }
  const video = videos[0] || null;

  // 3. Print files (fulfilment + digital downloads; digital files reach buyers
  //    through Etsy messages, so they are held to the same standard).
  ctx.progress(0.3, "Baskı dosyaları kopyalanıyor");
  const print = [];
  if (product.kind === "multi") {
    // No export: buyers and the print lab get the original files, per set.
    const files = [];
    await fs.mkdir(path.join(outbox, "print", "original"), { recursive: true });
    for (const [setIndex, arts] of setsOf(code)) {
      for (let k = 0; k < arts.length; k++) {
        const ext = path.extname(arts[k].source_file).toLowerCase();
        const relative = `print/original/set-${setIndex}-${k + 1}${ext}`;
        await scrubFile(productPath(code, arts[k].source_file), path.join(outbox, relative));
        files.push(await describeFile(path.join(outbox, relative), relative));
      }
    }
    print.push({ ratio: "original", files });
  }
  for (const ratio of product.kind === "multi" ? [] : ratiosFor(product.orientation)) {
    const files = [];
    for (const art of product.artworks) {
      const names = exportFileNames(art.position);
      for (const name of [names.jpg, names.pdf]) {
        const relative = `print/${ratio.folder}/${name}`;
        const src = productPath(code, "exports", ratio.folder, name);
        await fs.mkdir(path.join(outbox, "print", ratio.folder), { recursive: true });
        if (name.endsWith(".jpg")) await scrubFile(src, path.join(outbox, relative));
        else await fs.copyFile(src, path.join(outbox, relative));
        files.push(await describeFile(path.join(outbox, relative), relative));
      }
    }
    print.push({ ratio: ratio.key, width: ratio.width, height: ratio.height, files });
  }

  // 4. Manifest — only product data; no paths, hostnames or local timestamps.
  const content = getContent(code);
  const manifest = {
    schema: MANIFEST_SCHEMA,
    code,
    product: {
      setSize: product.setSize,
      orientation: product.orientation,
      priceKey: priceKeyOf(product),
      kind: product.kind,
      // Multi listings get the extra "Style" variation (same price on every style).
      styleVariation: product.kind === "multi",
      sets: product.kind === "multi" ? product.sets.length : undefined
    },
    listing: {
      title: content.title,
      description: content.description,
      tags: content.tags,
      altText: content.altText,
      sectionName: content.sectionName
    },
    media: { images, video, videos },
    print,
    builtAt: new Date().toISOString()
  };
  await fs.writeFile(path.join(outbox, "manifest.json"), JSON.stringify(manifest, null, 2));

  // 5. Audit every file in the outbox.
  const all = await listFiles(outbox);
  const findings = [];
  for (let i = 0; i < all.length; i++) {
    if (i % 5 === 0) ctx.progress(0.4 + 0.6 * (i / all.length), `Denetleniyor ${i + 1}/${all.length}`);
    const result = await auditFile(path.join(outbox, all[i]));
    for (const f of result.findings) findings.push({ file: all[i], issue: f.issue });
  }

  const totalBytes = [...images, ...videos, ...print.flatMap((p) => p.files)].reduce((s, f) => s + f.bytes, 0);
  const meta = { files: all.length, images: images.length, video: Boolean(video), videos: videos.length, totalBytes, findings, auditedAt: new Date().toISOString() };
  if (findings.length) {
    const error = new Error(`${findings.length} iz bulundu — Drive'a gönderim engellendi.`);
    error.meta = meta;
    throw error;
  }
  ctx.progress(1, `${all.length} dosya temiz`);
  return meta;
}

export async function listFiles(root, base = "") {
  const out = [];
  for (const entry of await fs.readdir(path.join(root, base), { withFileTypes: true })) {
    const relative = base ? `${base}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...(await listFiles(root, relative)));
    else if (entry.isFile() && !entry.name.startsWith(".")) out.push(relative);
  }
  return out.sort();
}

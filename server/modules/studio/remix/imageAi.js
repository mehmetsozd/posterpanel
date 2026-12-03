// OpenAI image generation for remixes: "here is one of our posters, make a
// new, different design in the same spirit". Same API usage as the proven
// call in poster-otomasyon (POST /v1/images/edits, multipart, b64 PNG back).

import fs from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readEnv } from "../../../config/env.js";
import { AppError } from "../../../core/errors.js";
import { getSetting, setSetting } from "../../../core/settings.js";

const execFileAsync = promisify(execFile);
const OPENAI_URL = "https://api.openai.com/v1/images/edits";
const REQUEST_TIMEOUT_MS = 8 * 60 * 1000;
// Longest edge of the reference sent to OpenAI; the model works from far less
// than print resolution and a smaller upload is faster and cheaper.
const MAX_INPUT_EDGE = 1536;

export const MODELS = [
  { id: "gpt-image-2.6-sunburst", label: "GPT Image 2.6 Sunburst — en yüksek kalite" },
  { id: "gpt-image-2.6-flare", label: "GPT Image 2.6 Flare — hızlı, taslak" },
  { id: "chatgpt-image-latest", label: "ChatGPT Image (ChatGPT'deki model)" }
];
export const QUALITIES = ["low", "medium", "high", "xhigh", "max"];
// Long edge of the generated image. The short edge follows the reference's
// aspect ratio. Photoshop's upscale stage takes it to print size afterwards.
export const SIZES = [
  { id: "standard", label: "Standart · uzun kenar 1536 px", edge: 1536 },
  { id: "large", label: "Büyük · uzun kenar 2048 px", edge: 2048 },
  { id: "xl", label: "En büyük · uzun kenar 3072 px", edge: 3072 }
];
export const VARIATIONS = {
  subtle: {
    label: "Yakın",
    hint: "Aynı konu ve kompozisyon hissi, farklı detaylar",
    text: "Keep the same subject and a similar layout, but redraw it: change the pose or arrangement of the main elements, the supporting details and background elements, and shift the colour palette to a neighbouring one."
  },
  balanced: {
    label: "Dengeli",
    hint: "Aynı tema ve stil, yeni kompozisyon",
    text: "Keep the theme, mood and art style, but design a new composition: different arrangement, viewpoint or framing of the subject, different supporting elements, and a related but noticeably different colour palette."
  },
  bold: {
    label: "Cesur",
    hint: "Sadece tema ve stil kalır, tasarım baştan",
    text: "Keep only the theme, the mood and the art style. Invent a fresh design around that theme: a different main subject or scene from the same world, a new composition and a new colour palette."
  }
};

// USD per 1M tokens (OpenAI pricing page, read 30 Nov 2026 — same table
// poster-otomasyon uses). Models not listed here get no cost estimate.
const PRICES = {
  "gpt-image-2.6-sunburst": { textIn: 5, textCached: 1.25, imageIn: 8, imageCached: 2, imageOut: 30 },
  "gpt-image-2.6-flare": { textIn: 5, textCached: 1.25, imageIn: 8, imageCached: 2, imageOut: 30 }
};

export const DEFAULT_PROMPT = `You are designing a brand-new poster artwork for a print shop. Image 1 is a poster from our own earlier collection — use it as the reference for theme and style only.

Create a NEW, clearly different design:
{variation}

Rules:
- Same art style, medium and finish as the reference (flat vector stays flat vector, painterly stays painterly, photographic stays photographic).
- It must not be a copy, crop, recolour or mirrored version of the reference. Seen side by side, they should read as two different designs from the same collection.
- Full-bleed artwork only: no frame, no mat, no wall, no room, no mockup, no border, no watermark, no signature.
- No text, unless lettering is the central design element of the reference; in that case write different wording of the same kind, spelled correctly.
- No brand names, logos, characters or likenesses of real people.
- Print-ready: crisp details, clean edges, balanced composition for a {orientation} poster.
{set}
{note}`;

const DEFAULTS = { model: MODELS[0].id, quality: "high", size: "large", variation: "balanced", prompt: DEFAULT_PROMPT };

export function remixSettings() {
  const stored = getSetting("remix.settings") || {};
  const usage = getSetting("remix.usage") || { images: 0, costUsd: 0 };
  return {
    ...DEFAULTS,
    ...stored,
    customPrompt: Boolean(stored.prompt),
    configured: Boolean(readEnv("OPENAI_API_KEY")),
    models: MODELS,
    qualities: QUALITIES,
    sizes: SIZES.map(({ id, label }) => ({ id, label })),
    variations: Object.entries(VARIATIONS).map(([id, v]) => ({ id, label: v.label, hint: v.hint })),
    usage
  };
}

export function saveRemixSettings(input = {}) {
  const current = getSetting("remix.settings") || {};
  const next = { ...current };
  if (input.model !== undefined) {
    const model = String(input.model).trim();
    if (!/^[\w.\-:]{3,80}$/.test(model)) throw new AppError("Geçersiz model adı.", 422);
    next.model = model;
  }
  if (input.quality !== undefined) {
    if (!QUALITIES.includes(input.quality)) throw new AppError("Geçersiz kalite.", 422);
    next.quality = input.quality;
  }
  if (input.size !== undefined) {
    if (!SIZES.some((s) => s.id === input.size)) throw new AppError("Geçersiz boyut.", 422);
    next.size = input.size;
  }
  if (input.variation !== undefined) {
    if (!VARIATIONS[input.variation]) throw new AppError("Geçersiz farklılık seviyesi.", 422);
    next.variation = input.variation;
  }
  if (input.resetPrompt) delete next.prompt;
  else if (input.prompt !== undefined) {
    const prompt = String(input.prompt).trim();
    if (prompt.length < 80) throw new AppError("Prompt çok kısa görünüyor.", 422);
    if (!prompt.includes("{variation}")) throw new AppError("Prompt içinde {variation} yer tutucusu olmalı.", 422);
    if (prompt === DEFAULT_PROMPT.trim()) delete next.prompt;
    else next.prompt = prompt;
  }
  setSetting("remix.settings", next);
  return remixSettings();
}

function recordUsage(costUsd) {
  const usage = getSetting("remix.usage") || { images: 0, costUsd: 0 };
  setSetting("remix.usage", { images: usage.images + 1, costUsd: Math.round((usage.costUsd + (costUsd || 0)) * 10000) / 10000 });
}

function costUsd(model, usage) {
  const price = PRICES[model];
  if (!price || !usage) return null;
  const input = usage.input_tokens_details || {};
  const output = usage.output_tokens_details || {};
  const imageIn = input.image_tokens ?? 0;
  const textIn = input.text_tokens ?? Math.max(0, (usage.input_tokens || 0) - imageIn);
  const cached = input.cached_tokens ?? 0;
  const cachedImage = Math.min(cached, imageIn);
  const cachedText = Math.min(cached - cachedImage, textIn);
  const imageOut = output.image_tokens ?? usage.output_tokens ?? 0;
  const dollars =
    ((imageIn - cachedImage) * price.imageIn +
      cachedImage * price.imageCached +
      (textIn - cachedText) * price.textIn +
      cachedText * price.textCached +
      imageOut * price.imageOut) /
    1_000_000;
  return Math.round(dollars * 10000) / 10000;
}

export async function imageSize(file) {
  const { stdout } = await execFileAsync("sips", ["-g", "pixelWidth", "-g", "pixelHeight", file]);
  return { width: Number(stdout.match(/pixelWidth: (\d+)/)?.[1]), height: Number(stdout.match(/pixelHeight: (\d+)/)?.[1]) };
}

// Output size with the reference's aspect ratio. The model accepts custom
// sizes whose edges are multiples of 16, up to 3840 px and 8.3 MP.
export function outputSize({ width, height }, sizeId) {
  const edge = (SIZES.find((s) => s.id === sizeId) || SIZES[1]).edge;
  const ratio = Math.min(Math.max(width / height, 1 / 3), 3);
  const snap = (v) => Math.max(256, Math.round(v / 16) * 16);
  let w = ratio >= 1 ? edge : snap(edge * ratio);
  let h = ratio >= 1 ? snap(edge / ratio) : edge;
  while (w * h > 8_300_000) {
    w = snap(w * 0.95);
    h = snap(h * 0.95);
  }
  return `${w}x${h}`;
}

// PNG copy of a reference, capped at MAX_INPUT_EDGE.
export async function prepareReference(sourceFile, workPath) {
  await fs.mkdir(path.dirname(workPath), { recursive: true });
  await execFileAsync("sips", ["-s", "format", "png", "-Z", String(MAX_INPUT_EDGE), sourceFile, "--out", workPath]);
  return workPath;
}

export function buildPrompt({ settings, variation, orientation, setSize, position, note }) {
  const level = VARIATIONS[variation] || VARIATIONS[settings.variation] || VARIATIONS.balanced;
  const orientationText = { vertical: "portrait (vertical)", horizontal: "landscape (horizontal)", square: "square" }[orientation] || "portrait";
  let set = "";
  if (setSize > 1) {
    set = `- This is piece ${position} of a matching set of ${setSize} posters sold and hung together.`;
    set +=
      position > 1
        ? ` The image${position > 2 ? "s" : ""} after image 1 ${position > 2 ? "are" : "is"} the already finished new piece${position > 2 ? "s" : ""} of this set: match ${position > 2 ? "their" : "its"} style, palette, line quality, background and level of detail exactly so the set looks unified, while the subject follows the reference (image 1) and differs from the other pieces.`
        : " The other pieces will be made to match this one.";
  }
  const extra = String(note || "").trim();
  return (settings.prompt || DEFAULT_PROMPT)
    .replaceAll("{variation}", level.text)
    .replaceAll("{orientation}", orientationText)
    .replaceAll("{set}", set)
    .replaceAll("{note}", extra ? `- Extra direction from the shop owner: ${extra}` : "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// files[0] is the reference; any further files are finished sibling pieces.
export async function generateImage({ model, quality, size, prompt, files, signal }) {
  const key = readEnv("OPENAI_API_KEY");
  if (!key) throw new AppError("OPENAI_API_KEY .env'de tanımlı değil.", 409);

  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const form = new FormData();
    form.append("model", model);
    form.append("prompt", prompt);
    form.append("quality", quality);
    form.append("size", size);
    form.append("output_format", "png");
    for (const file of files) form.append("image[]", new Blob([await fs.readFile(file)], { type: "image/png" }), path.basename(file));

    let response;
    try {
      response = await fetch(OPENAI_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}` },
        body: form,
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]) : AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      });
    } catch (error) {
      if (signal?.aborted) throw new AppError("İptal edildi.", 499);
      lastError = new AppError(`OpenAI'a ulaşılamadı: ${error.message}`, 502);
      continue;
    }
    const data = await response.json().catch(() => ({}));
    if (response.status === 429 || response.status >= 500) {
      lastError = new AppError(`OpenAI: ${data?.error?.message || `HTTP ${response.status}`}`, 502);
      await new Promise((r) => setTimeout(r, 4000 * (attempt + 1)));
      continue;
    }
    if (!response.ok) throw new AppError(`OpenAI: ${data?.error?.message || `HTTP ${response.status}`}`, 422);
    const b64 = data?.data?.[0]?.b64_json;
    if (!b64) throw new AppError("OpenAI görsel döndürmedi.", 502);
    const cost = costUsd(model, data.usage);
    recordUsage(cost);
    return { bytes: Buffer.from(b64, "base64"), costUsd: cost };
  }
  throw lastError || new AppError("OpenAI isteği başarısız.", 502);
}

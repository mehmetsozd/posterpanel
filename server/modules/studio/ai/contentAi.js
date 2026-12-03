// Listing copy (title, description, alt text, 13 tags) from the operator's own
// rules prompt + the product images, via OpenAI. Cost discipline:
//   - one request per product; the rules go first and never change between
//     calls, so OpenAI's automatic prompt caching discounts them;
//   - images are downscaled local thumbnails, not the 7500 px exports;
//   - low reasoning effort; at most ONE fix-up call when hard limits are broken;
//   - every call's token usage is recorded and shown in the panel.

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readEnv } from "../../../config/env.js";
import { getDb } from "../../../db/database.js";
import { AppError } from "../../../core/errors.js";
import { getSetting, setSetting } from "../../../core/settings.js";
import { listArtImages, listProductMockups, normalizeTags, setsOf, TAG_MAX_COUNT, TITLE_MAX_LENGTH } from "../products.js";
import { ensureThumb } from "../thumbs.js";
import { productPath } from "../workspace.js";

const OPENAI_URL = "https://api.openai.com/v1/chat/completions";
const DEFAULT_MODEL = "gpt-5.4-mini";
const ALT_MAX = 250;
const IMAGE_MAX_PX = 1024;
const RECENT_TITLES = 20;
const RULES_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "listing-rules.md");

// Fixed output contract appended after the (editable) rules, so editing the
// rules in the panel can never break parsing.
const OUTPUT_CONTRACT = `

---

## OUTPUT (API)

Return ONLY a JSON object with exactly these keys:
{"title": string, "description": string, "altText": string, "tags": string[]}

- description: the single top paragraph, a blank line, the line "Perfect For:", then exactly 4 lines each starting with "• ".
- tags: exactly ${TAG_MAX_COUNT} items, lowercase, each at most 20 characters.
- No markdown, no code fences, no character counts, no extra keys or commentary.`;

const SCHEMA = {
  type: "json_schema",
  json_schema: {
    name: "etsy_listing",
    strict: true,
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["title", "description", "altText", "tags"],
      properties: {
        title: { type: "string" },
        description: { type: "string" },
        altText: { type: "string" },
        tags: { type: "array", items: { type: "string" } }
      }
    }
  }
};

// ── Settings ────────────────────────────────────────────────────────────────

export async function defaultRules() {
  return fs.readFile(RULES_FILE, "utf8");
}

export async function aiSettings() {
  const custom = getSetting("ai.rules");
  return {
    configured: Boolean(readEnv("OPENAI_API_KEY")),
    model: getSetting("ai.model") || readEnv("OPENAI_MODEL", DEFAULT_MODEL),
    rules: custom || (await defaultRules()),
    customRules: Boolean(custom),
    usage: getSetting("ai.usage") || { requests: 0, inputTokens: 0, cachedTokens: 0, outputTokens: 0 }
  };
}

export async function saveAiSettings({ model, rules, resetRules }) {
  if (model !== undefined) {
    const value = String(model).trim();
    if (!/^[\w.\-:]{3,80}$/.test(value)) throw new AppError("Geçersiz model adı.", 422);
    setSetting("ai.model", value);
  }
  if (resetRules) setSetting("ai.rules", null);
  else if (rules !== undefined) {
    const text = String(rules).trim();
    if (text.length < 200) throw new AppError("Kural metni çok kısa görünüyor.", 422);
    setSetting("ai.rules", text);
  }
  return aiSettings();
}

function recordUsage(usage) {
  const total = getSetting("ai.usage") || { requests: 0, inputTokens: 0, cachedTokens: 0, outputTokens: 0 };
  setSetting("ai.usage", {
    requests: total.requests + 1,
    inputTokens: total.inputTokens + (usage?.prompt_tokens || 0),
    cachedTokens: total.cachedTokens + (usage?.prompt_tokens_details?.cached_tokens || 0),
    outputTokens: total.outputTokens + (usage?.completion_tokens || 0)
  });
}

// ── OpenAI call ─────────────────────────────────────────────────────────────

// Newer models reject some params (e.g. reasoning_effort on non-reasoning
// models, json_schema on older ones). Strip/downgrade and retry instead of failing.
function downgrade(body, errorText) {
  let param = null;
  try {
    param = JSON.parse(errorText)?.error?.param || null;
  } catch {}
  const mentions = (name) => param === name || errorText.includes(name);
  if (mentions("reasoning_effort") && body.reasoning_effort) {
    delete body.reasoning_effort;
    return true;
  }
  if ((mentions("response_format") || mentions("json_schema")) && body.response_format?.type === "json_schema") {
    body.response_format = { type: "json_object" };
    return true;
  }
  if (mentions("max_completion_tokens") && body.max_completion_tokens) {
    body.max_tokens = body.max_completion_tokens;
    delete body.max_completion_tokens;
    return true;
  }
  return false;
}

async function chat(messages, model) {
  const key = readEnv("OPENAI_API_KEY");
  if (!key) throw new AppError("OPENAI_API_KEY .env'de tanımlı değil.", 409);
  const body = { model, messages, response_format: SCHEMA, reasoning_effort: "low", max_completion_tokens: 4000 };

  for (let attempt = 0; attempt < 4; attempt++) {
    const response = await fetch(OPENAI_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(180_000)
    });
    const text = await response.text();
    if (response.status === 400 && downgrade(body, text)) continue;
    if (response.status === 429 || response.status >= 500) {
      await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
      continue;
    }
    if (!response.ok) {
      let message = text.slice(0, 300);
      try {
        message = JSON.parse(text).error.message;
      } catch {}
      throw new AppError(`OpenAI: ${message}`, 502);
    }
    const data = JSON.parse(text);
    recordUsage(data.usage);
    const content = data.choices?.[0]?.message?.content || "";
    let parsed;
    try {
      parsed = JSON.parse(content);
    } catch {
      throw new AppError("OpenAI geçerli JSON döndürmedi.", 502);
    }
    return { parsed, raw: content, usage: data.usage };
  }
  throw new AppError("OpenAI isteği tekrar denemelere rağmen başarısız.", 502);
}

// ── Inputs ──────────────────────────────────────────────────────────────────

async function dataUrl(src, thumbPath) {
  const file = await ensureThumb(src, thumbPath, IMAGE_MAX_PX);
  return `data:image/jpeg;base64,${(await fs.readFile(file)).toString("base64")}`;
}

async function buildImages(product) {
  const parts = [];
  // Multi products: the first set stands for the listing (keeps the request small).
  const arts = product.kind === "multi" ? [...setsOf(product.code).values()][0] || [] : listArtImages(product.code);
  for (const art of arts) {
    const src = productPath(product.code, art.upscaled_file || art.source_file);
    parts.push(await dataUrl(src, productPath(product.code, "thumbs", `ai-art-${art.position}.jpg`)));
  }
  // The first rendered mockup shows the frame colour/material the rules ask for.
  const mockup = listProductMockups(product.code).find((m) => m.mockup_id != null && m.status === "done" && m.rendered_file);
  if (mockup) parts.push(await dataUrl(productPath(product.code, mockup.rendered_file), productPath(product.code, "thumbs", "ai-mockup.jpg")));
  return { urls: parts, hasMockup: Boolean(mockup) };
}

function recentTitles(code) {
  return getDb()
    .prepare(
      `SELECT c.title FROM product_content c JOIN products p ON p.code = c.product_code
       WHERE c.product_code != ? AND c.title != '' ORDER BY c.updated_at DESC LIMIT ?`
    )
    .all(code, RECENT_TITLES)
    .map((r) => r.title);
}

function userMessage(product, images, titles) {
  const pieces =
    product.kind === "multi"
      ? `Set of 3 prints sold together. The listing offers ${product.sets.length} different sets of 3; the images show one of them`
      : product.setSize > 1
        ? `Set of ${product.setSize} prints sold together`
        : "Single print";
  const lines = [
    `Product: ${pieces}. Orientation: ${product.orientation}.`,
    images.hasMockup
      ? `Images: the first ${images.urls.length - 1} show the artwork itself; the last one is a listing mockup showing how it looks framed.`
      : `Images: the artwork itself (no frame shown).`,
    product.origin?.sourceTitle
      ? `This artwork is a new design in the spirit of an older one that was sold under the title "${product.origin.sourceTitle}". Write a fresh listing for what you see; do not reuse that title's wording.`
      : null,
    titles.length ? `Existing titles in this shop — differentiate from these, do not cannibalise:\n${titles.map((t) => `- ${t}`).join("\n")}` : null,
    "Write the listing now."
  ].filter(Boolean);
  return [{ type: "text", text: lines.join("\n\n") }, ...images.urls.map((url) => ({ type: "image_url", image_url: { url, detail: "auto" } }))];
}

// ── Validation ──────────────────────────────────────────────────────────────

const ALL_CAPS_WORD = /\b[A-Z]{2,}\b/g;

function sanitize(parsed) {
  return {
    // All-caps words are fixed mechanically (Etsy rejects them in titles).
    title: String(parsed.title || "").replace(/\s+/g, " ").trim().replace(ALL_CAPS_WORD, (w) => w[0] + w.slice(1).toLowerCase()),
    description: String(parsed.description || "").replace(/\r/g, "").trim(),
    altText: String(parsed.altText || "").replace(/\s+/g, " ").trim(),
    tags: normalizeTags((parsed.tags || []).map((t) => String(t).toLowerCase()))
  };
}

function problems(listing) {
  const issues = [];
  if (!listing.title) issues.push("title is empty");
  if (listing.title.length > TITLE_MAX_LENGTH) issues.push(`title is ${listing.title.length} characters; must be at most ${TITLE_MAX_LENGTH}`);
  if (listing.altText.length > ALT_MAX) issues.push(`altText is ${listing.altText.length} characters; must be at most ${ALT_MAX}`);
  if (listing.tags.length !== TAG_MAX_COUNT) issues.push(`need exactly ${TAG_MAX_COUNT} distinct tags of at most 20 characters; got ${listing.tags.length} usable`);
  const bullets = listing.description.split("\n").filter((l) => l.trim().startsWith("•")).length;
  if (!/Perfect For:/.test(listing.description) || bullets !== 4) issues.push(`description must end with "Perfect For:" and exactly 4 "• " bullets (found ${bullets})`);
  return issues;
}

// Last resort after the single fix-up: trim at a natural boundary.
function hardFit(listing) {
  let { title, altText } = listing;
  if (title.length > TITLE_MAX_LENGTH) {
    const cut = title.slice(0, TITLE_MAX_LENGTH);
    title = (cut.lastIndexOf(",") > 80 ? cut.slice(0, cut.lastIndexOf(",")) : cut.slice(0, cut.lastIndexOf(" "))).trim();
  }
  if (altText.length > ALT_MAX) {
    const cut = altText.slice(0, ALT_MAX);
    altText = cut.lastIndexOf(". ") > 150 ? cut.slice(0, cut.lastIndexOf(". ") + 1) : cut.slice(0, cut.lastIndexOf(" ")).trim();
  }
  return { ...listing, title, altText };
}

function addUsage(a, b) {
  return {
    inputTokens: (a?.inputTokens || 0) + (b?.prompt_tokens || 0),
    cachedTokens: (a?.cachedTokens || 0) + (b?.prompt_tokens_details?.cached_tokens || 0),
    outputTokens: (a?.outputTokens || 0) + (b?.completion_tokens || 0)
  };
}

export async function generateListing(product, { onProgress } = {}) {
  const settings = await aiSettings();
  if (!settings.configured) throw new AppError("OPENAI_API_KEY .env'de tanımlı değil.", 409);
  onProgress?.(0.1, "Görseller hazırlanıyor");
  const images = await buildImages(product);
  const messages = [
    { role: "system", content: settings.rules + OUTPUT_CONTRACT },
    { role: "user", content: userMessage(product, images, recentTitles(product.code)) }
  ];

  onProgress?.(0.3, `${settings.model} yazıyor`);
  const first = await chat(messages, settings.model);
  let usage = addUsage(null, first.usage);
  let listing = sanitize(first.parsed);
  let attempts = 1;

  const issues = problems(listing);
  if (issues.length) {
    onProgress?.(0.7, "Kural dışı kısımlar düzeltiliyor");
    const fix = await chat(
      [
        ...messages,
        { role: "assistant", content: first.raw },
        { role: "user", content: `Fix only these problems and return the full JSON again:\n- ${issues.join("\n- ")}` }
      ],
      settings.model
    );
    usage = addUsage(usage, fix.usage);
    listing = sanitize(fix.parsed);
    attempts = 2;
  }

  listing = hardFit(listing);
  return { listing, usage, model: settings.model, attempts, remainingIssues: problems(listing) };
}

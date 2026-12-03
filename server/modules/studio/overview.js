// Dashboard numbers for the studio, plus the buyer message used on the best
// seller view (digital-download delivery through the product's Drive link).

import { readEnv } from "../../config/env.js";
import { getDb } from "../../db/database.js";
import { AppError } from "../../core/errors.js";
import { getSetting, setSetting } from "../../core/settings.js";
import { driveStatus } from "../shared/googleDrive.js";
import { listBatches, productState } from "./batches.js";
import { listProducts, productCounts } from "./products.js";
import { publishSyncInfo } from "./publishStatus.js";
import { remixCounts } from "./remix/remix.js";
import { STAGE_LABELS } from "./stages.js";

export function studioOverview() {
  const active = listProducts({ view: "active" });
  const states = { setup: 0, waiting: 0, running: 0, failed: 0 };
  const attention = [];
  for (const product of active) {
    const state = productState(product);
    if (states[state] !== undefined) states[state] += 1;
    if (state === "failed") {
      const stage = Object.keys(product.stages).find((s) => product.stages[s].status === "failed");
      attention.push({ code: product.code, thumbUrl: product.artworks[0]?.thumbUrl || null, stage, stageLabel: STAGE_LABELS[stage] || stage, error: product.stages[stage]?.error || "" });
    }
  }
  const published = getDb()
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN json_extract(publish_json, '$.state') = 'active' THEN 1 ELSE 0 END) AS live
       FROM products WHERE publish_json IS NOT NULL`
    )
    .get();
  return {
    counts: productCounts(),
    states,
    attention: attention.slice(0, 8),
    published: { total: published.total || 0, live: published.live || 0, ...publishSyncInfo() },
    remix: remixCounts(),
    batches: listBatches({ limit: 5 }),
    connections: { drive: driveStatus().configured, ai: Boolean(readEnv("OPENAI_API_KEY")) }
  };
}

export const DEFAULT_DELIVERY_MESSAGE = `Hi!

Thank you so much for your purchase — I truly appreciate your support!

Your digital files are ready to download here:
👉 {link}

📌 A few quick notes:
• The link gives you instant access — no waiting needed.
• Please download the files to your own device, as the link may be updated in the future.
• Files are for personal use only and cannot be resold or redistributed.

If you have any trouble accessing the files or have any questions, just reply to this message — I'm happy to help!

If you love your purchase, a 5-star review would mean the world to me ⭐⭐⭐⭐⭐

Thanks again and enjoy! 💛`;

export function deliveryMessage() {
  const custom = getSetting("studio.deliveryMessage");
  return { text: custom || DEFAULT_DELIVERY_MESSAGE, custom: Boolean(custom) };
}

export function saveDeliveryMessage({ text, reset }) {
  if (reset) setSetting("studio.deliveryMessage", null);
  else {
    const value = String(text || "").replace(/\r/g, "").trim();
    if (!value.includes("{link}")) throw new AppError("Mesajda {link} yer tutucusu olmalı (Drive linki oraya yazılır).", 422);
    setSetting("studio.deliveryMessage", value);
  }
  return deliveryMessage();
}

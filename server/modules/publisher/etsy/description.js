// The fixed shop block that goes under every product's own description. The
// studio (AI or operator) writes only the product part; the publisher appends
// this block when creating the listing.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AppError } from "../../../core/errors.js";
import { getSetting, setSetting } from "../../../core/settings.js";

const DEFAULT_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "description-footer.txt");

export function defaultFooter() {
  // \r stripped in case git checked the file out with Windows line endings.
  return fs.readFileSync(DEFAULT_FILE, "utf8").replace(/\r/g, "").trim();
}

export function getFooter() {
  const custom = getSetting("etsy.descriptionFooter");
  return { text: custom || defaultFooter(), custom: Boolean(custom) };
}

export function saveFooter({ text, reset }) {
  if (reset) setSetting("etsy.descriptionFooter", null);
  else {
    const value = String(text || "").replace(/\r/g, "").trim();
    if (value.length < 20) throw new AppError("Sabit blok çok kısa görünüyor.", 422);
    setSetting("etsy.descriptionFooter", value);
  }
  return getFooter();
}

export function composeDescription(productDescription) {
  return `${String(productDescription || "").trim()}\n\n${getFooter().text}`;
}

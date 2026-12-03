// Listing fields that are the same for every product: materials, stock
// quantity, and the "Style" options offered on multi-set listings (third Etsy
// variation, never changes the price). Defaults = poster-otomasyon values.

import { AppError } from "../../../core/errors.js";
import { getSetting, setSetting } from "../../../core/settings.js";

export const MAX_MATERIALS = 13;
const DEFAULTS = {
  materials: ["Semi Glossy", "170gsm Paper", "FSC Certified", "Giclee Print", "Archival Ink"],
  quantity: 999,
  styleLabel: "Style",
  styles: ["Light", "Dark", "Blur"]
};

export function getListingDetails() {
  const stored = getSetting("listing.details");
  return { ...DEFAULTS, ...(stored || {}), custom: Boolean(stored) };
}

export function saveListingDetails(input) {
  const materials = [
    ...new Set(
      (Array.isArray(input.materials) ? input.materials : String(input.materials || "").split(","))
        .map((m) => String(m).trim())
        .filter(Boolean)
    )
  ];
  if (materials.length > MAX_MATERIALS) throw new AppError(`Etsy en fazla ${MAX_MATERIALS} malzeme kabul ediyor.`, 422);
  // Etsy: letters, numbers and spaces only, max 45 characters each.
  const bad = materials.find((m) => m.length > 45 || !/^[\p{L}\p{N}\s]+$/u.test(m));
  if (bad) throw new AppError(`Geçersiz malzeme: "${bad}" (sadece harf, rakam, boşluk; en fazla 45 karakter).`, 422);

  const quantity = Number(input.quantity);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) throw new AppError("Stok adedi 1–999 arası olmalı.", 422);

  const styles = [
    ...new Set(
      (Array.isArray(input.styles) ? input.styles : String(input.styles ?? DEFAULTS.styles.join(",")).split(","))
        .map((v) => String(v).trim())
        .filter(Boolean)
    )
  ];
  if (!styles.length) throw new AppError("En az bir style seçeneği gerekli.", 422);
  if (styles.length > 10) throw new AppError("En fazla 10 style seçeneği olabilir.", 422);
  const longStyle = styles.find((v) => v.length > 20);
  if (longStyle) throw new AppError(`Style seçeneği 20 karakteri geçiyor: "${longStyle}"`, 422);
  const styleLabel = String(input.styleLabel ?? DEFAULTS.styleLabel).trim().slice(0, 45) || DEFAULTS.styleLabel;

  setSetting("listing.details", { materials, quantity, styles, styleLabel, savedAt: new Date().toISOString() });
  return getListingDetails();
}

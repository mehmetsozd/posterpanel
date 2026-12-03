// Pure pipeline rules (no I/O), shared by the stage engine and the product DTO.
import { videoNeedsStyle } from "./library.js";

export const PIPELINE = ["upscale", "export", "mockups", "video", "content", "audit", "drive"];
export const JOB_STAGES = ["upscale", "export", "mockups", "video", "content", "audit", "drive"];

export const finished = (s) => s?.status === "done" || s?.status === "skipped";

export function canRun(product, stage) {
  const s = product.stages;
  const fail = (reason) => ({ ok: false, reason });
  if (product.archivedAt) return fail("Ürün arşivde.");
  switch (stage) {
    case "upscale":
      if (product.kind === "multi") return fail("Çoklu set ürünlerinde upscale yok; görseller olduğu gibi kullanılır.");
      return product.skipUpscale ? fail("Upscale bu ürün için atlandı.") : { ok: true };
    case "export":
      if (product.kind === "multi") return fail("Çoklu set ürünlerinde export yok; orijinal dosyalar teslim edilir.");
      return finished(s.upscale) ? { ok: true } : fail("Önce upscale bitmeli (ya da atlanmalı).");
    case "mockups":
      if (!finished(s.upscale)) return fail("Önce upscale bitmeli (ya da atlanmalı).");
      return product.mockups.length ? { ok: true } : fail("Mockup seçilmedi.");
    case "video":
      if (product.skipVideo) return fail("Video bu ürün için atlandı.");
      if (!finished(s.upscale)) return fail("Önce upscale bitmeli (ya da atlanmalı).");
      if (product.kind === "multi") {
        if (!product.videos.length) return fail("Video için set seçilmedi (Setler bölümü).");
        if (product.videos.some((v) => !v.style)) return fail("Her video için bir stil seç.");
        return { ok: true };
      }
      if (videoNeedsStyle(product) && !product.videoStyle) return fail("Video stili seçilmedi.");
      return { ok: true };
    case "content":
      // Job = AI generation; without a key the operator writes it by hand.
      return product.aiAvailable ? { ok: true } : fail("İçerik eksik — başlık, açıklama ve tag'leri yaz.");
    case "audit":
      if (!finished(s.export)) return fail("Export bitmedi.");
      if (s.mockups.status !== "done") return fail("Mockup render bitmedi.");
      if (!finished(s.video)) return fail("Video bitmedi (ya da atlanmadı).");
      if (s.content.status !== "done") return fail("İçerik eksik: başlık, açıklama ve en az bir tag gerekli.");
      return { ok: true };
    case "drive":
      return s.audit.status === "done" ? { ok: true } : fail("Önce iz denetimi geçmeli.");
    default:
      return fail(`Bilinmeyen aşama: ${stage}`);
  }
}

// What the operator (or autopilot) should look at next.
export function nextStep(product) {
  for (const stage of PIPELINE) {
    const s = product.stages[stage];
    if (finished(s)) continue;
    if (s.status === "queued" || s.status === "running") return { stage, state: s.status };
    if (s.status === "failed") return { stage, state: "failed", reason: s.error };
    const check = canRun(product, stage);
    return { stage, state: check.ok ? "ready" : "blocked", reason: check.reason || null };
  }
  return { stage: null, state: "complete" };
}

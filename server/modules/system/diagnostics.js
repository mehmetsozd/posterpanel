import fs from "node:fs/promises";
import { APP_MODE } from "../../config/env.js";
import { dataDir } from "../../config/paths.js";
import { getShieldStatus } from "../../core/etsyShield.js";
import { registerJobHandler } from "../../core/jobQueue.js";

// Each check returns { status: "ok" | "warn" | "fail", detail }.
// Mode modules add their own checks via registerDiagnosticCheck().
const checks = [];

export function registerDiagnosticCheck({ id, label, group = "Sistem", run }) {
  checks.push({ id, label, group, run });
}

registerDiagnosticCheck({
  id: "node",
  label: "Node.js sürümü",
  run: async () => {
    const [major, minor] = process.versions.node.split(".").map(Number);
    const ok = major > 22 || (major === 22 && minor >= 13);
    return ok
      ? { status: "ok", detail: process.version }
      : { status: "fail", detail: `${process.version} — en az 22.13 gerekli (node:sqlite).` };
  }
});

registerDiagnosticCheck({
  id: "data-dir",
  label: "Veri klasörü yazılabilir",
  run: async () => {
    await fs.mkdir(dataDir, { recursive: true });
    await fs.access(dataDir, fs.constants.W_OK);
    return { status: "ok", detail: dataDir };
  }
});

registerDiagnosticCheck({
  id: "etsy-shield",
  label: "Etsy kalkanı",
  group: "Güvenlik",
  run: async () => {
    const shield = getShieldStatus();
    if (APP_MODE === "publisher") {
      return { status: "ok", detail: "Yayın modunda kalkan kapalı — Etsy bağlantısı bu makinenin görevi." };
    }
    if (shield.installed && shield.selfTest?.ok) {
      return { status: "ok", detail: "Etsy alan adlarına giden tüm bağlantılar engelleniyor (fetch + DNS)." };
    }
    return { status: "fail", detail: "Kalkan kurulu değil ya da doğrulanamadı." };
  }
});

export function registerSystemJobs() {
  registerJobHandler("system.diagnostics", {
    lane: "system",
    run: async (ctx) => {
      const results = [];
      for (let i = 0; i < checks.length; i++) {
        const check = checks[i];
        ctx.progress(i / checks.length, check.label);
        let outcome;
        try {
          outcome = await check.run();
        } catch (error) {
          outcome = { status: "fail", detail: error?.message || String(error) };
        }
        results.push({ id: check.id, label: check.label, group: check.group, ...outcome });
      }
      const failCount = results.filter((r) => r.status === "fail").length;
      const warnCount = results.filter((r) => r.status === "warn").length;
      const summary = failCount ? "fail" : warnCount ? "warn" : "ok";
      ctx.progress(
        1,
        failCount || warnCount
          ? `${results.length} kontrol · ${failCount} hata · ${warnCount} uyarı`
          : `${results.length} kontrol · hepsi tamam`
      );
      return { summary, checks: results, at: new Date().toISOString() };
    }
  });
}

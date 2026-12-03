import fs from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { DatabaseSync } from "node:sqlite";
import { registerDiagnosticCheck } from "../system/diagnostics.js";
import { driveRoutes } from "../shared/driveRoutes.js";
import { driveStatus } from "../shared/googleDrive.js";
import { photoshop, posterDatabasePath, posterRoot, posterStorageDir } from "./config.js";
import { studioRoutes } from "./routes.js";
import { aiSettings } from "./ai/contentAi.js";
import { recoverInterruptedStages, registerStageJobs } from "./stages.js";
import { recoverInterruptedRemixes, registerRemixJob } from "./remix/remix.js";

const execFileAsync = promisify(execFile);

export async function mountStudio(app) {
  recoverInterruptedStages();
  registerStageJobs();
  recoverInterruptedRemixes();
  registerRemixJob();
  app.use("/api/studio", studioRoutes);
  app.use("/api/drive", driveRoutes);
  registerStudioChecks();
}

function registerStudioChecks() {
  registerDiagnosticCheck({
    id: "platform",
    label: "macOS",
    group: "Photoshop",
    run: async () =>
      process.platform === "darwin"
        ? { status: "ok", detail: "Photoshop otomasyonu osascript ile çalışır." }
        : { status: "fail", detail: `Stüdyo modu macOS gerektirir (şu an: ${process.platform}).` }
  });

  registerDiagnosticCheck({
    id: "photoshop-app",
    label: "Photoshop uygulaması",
    group: "Photoshop",
    run: async () => {
      try {
        await execFileAsync("open", ["-Ra", photoshop.appName]);
        return { status: "ok", detail: photoshop.appName };
      } catch {
        return { status: "fail", detail: `"${photoshop.appName}" bulunamadı. PHOTOSHOP_APP_NAME değerini kontrol et.` };
      }
    }
  });

  registerDiagnosticCheck({
    id: "photoshop-actions",
    label: "Photoshop action'ları",
    group: "Photoshop",
    run: async () => ({
      status: "ok",
      detail: `Upscale: ${photoshop.actionSet} › ${photoshop.upscaleAction} · Video: ${photoshop.videoActionSet} › ${photoshop.videoAction}`
    })
  });

  registerDiagnosticCheck({
    id: "poster-root",
    label: "poster-otomasyon klasörü",
    group: "Varlık kütüphanesi",
    run: async () => {
      await fs.access(posterStorageDir);
      return { status: "ok", detail: posterRoot };
    }
  });

  registerDiagnosticCheck({
    id: "mockup-library",
    label: "Mockup PSD kütüphanesi",
    group: "Varlık kütüphanesi",
    run: async () => {
      const db = new DatabaseSync(posterDatabasePath, { readOnly: true });
      try {
        const { n } = db.prepare("SELECT COUNT(*) AS n FROM mockups WHERE status = 'active'").get();
        return n ? { status: "ok", detail: `${n} aktif mockup` } : { status: "warn", detail: "Aktif mockup bulunamadı." };
      } finally {
        db.close();
      }
    }
  });

  registerDiagnosticCheck({
    id: "video-output",
    label: "Video action çıktı klasörü",
    group: "Varlık kütüphanesi",
    run: async () => {
      await fs.access(photoshop.videoOutputDir);
      return { status: "ok", detail: photoshop.videoOutputDir };
    }
  });

  registerDiagnosticCheck({
    id: "ffmpeg",
    label: "Video temizleyici (ffmpeg)",
    group: "Güvenlik",
    run: async () => {
      const { default: ffmpeg } = await import("ffmpeg-static");
      const { stdout } = await execFileAsync(ffmpeg, ["-version"]);
      return { status: "ok", detail: stdout.split("\n")[0] };
    }
  });

  registerDiagnosticCheck({
    id: "openai",
    label: "AI içerik (OpenAI)",
    group: "Bağlantılar",
    run: async () => {
      const s = await aiSettings();
      return s.configured
        ? { status: "ok", detail: `${s.model} · ${s.customRules ? "özel kurallar" : "varsayılan kurallar"} · ${s.usage.requests} istek yapıldı` }
        : { status: "warn", detail: "OPENAI_API_KEY yok — içerik elle yazılır." };
    }
  });

  registerDiagnosticCheck({
    id: "drive",
    label: "Google Drive",
    group: "Bağlantılar",
    run: async () => {
      const s = driveStatus();
      if (s.configured) return { status: "ok", detail: `${s.account?.email || "bağlı"} · kök klasör ${s.rootFolderId}` };
      if (!s.hasClient) return { status: "warn", detail: "GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET .env'de yok." };
      if (!s.hasToken) return { status: "warn", detail: "Hesap bağlanmadı (Sistem › Bağlantılar)." };
      return { status: "warn", detail: "Kök klasör seçilmedi." };
    }
  });
}

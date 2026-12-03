import { registerDiagnosticCheck } from "../system/diagnostics.js";
import { driveRoutes } from "../shared/driveRoutes.js";
import { driveStatus } from "../shared/googleDrive.js";
import { etsyRoutes } from "./etsy/routes.js";
import { getAppCredentials, getTokens } from "./etsy/client.js";
import { getShop } from "./etsy/oauth.js";
import { configIssues } from "./etsy/shop.js";
import { egressIp } from "./egress.js";
import { catalogRoutes } from "./catalogRoutes.js";
import { listingSettingsRoutes } from "./listing/routes.js";
import { publishRoutes } from "./publish/routes.js";
import { enqueueBulk, publishReadiness, registerPublishJob } from "./publish/publishJob.js";
import { getPublishOptions, startAutoPublish } from "./publish/options.js";
import { listCatalog } from "./catalog.js";

export async function mountPublisher(app) {
  app.use("/api/drive", driveRoutes);
  app.use("/api/etsy", etsyRoutes);
  app.use("/api/catalog", catalogRoutes);
  app.use("/api/listing-settings", listingSettingsRoutes);
  app.use("/api/publish", publishRoutes);
  app.get("/api/publisher/egress", async (_req, res) => res.json(await egressIp({ force: true })));
  app.get("/api/publisher/overview", (_req, res) => res.json(publisherOverview()));
  registerPublishJob();
  startAutoPublish({ enqueueBulk, publishReadiness });
  registerPublisherChecks();
}

function publisherOverview() {
  const { products, syncedAt } = listCatalog();
  const counts = { total: products.length, ready: 0, draft: 0, live: 0, outdated: 0 };
  for (const p of products) {
    if (!p.publish) counts.ready += 1;
    else {
      counts[p.publish.state === "active" ? "live" : "draft"] += 1;
      if (p.publish.outdated) counts.outdated += 1;
    }
  }
  return { counts, syncedAt, readiness: publishReadiness(), options: getPublishOptions(), shop: getShop(), recent: products.slice(0, 8) };
}

function registerPublisherChecks() {
  registerDiagnosticCheck({
    id: "platform",
    label: "Yayın makinesi",
    run: async () =>
      process.platform === "win32"
        ? { status: "ok", detail: "Windows" }
        : { status: "warn", detail: `Yayın modu Windows proxy makinesi için tasarlandı (şu an: ${process.platform}).` }
  });

  registerDiagnosticCheck({
    id: "egress",
    label: "Çıkış IP'si",
    group: "Güvenlik",
    run: async () => {
      const result = await egressIp({ force: true });
      return result.ip
        ? { status: "ok", detail: `${result.ip} — Etsy bu makineyi bu IP'den görür. Proxy IP'nle aynı olmalı.` }
        : { status: "warn", detail: `Çıkış IP'si okunamadı: ${result.error}` };
    }
  });

  registerDiagnosticCheck({
    id: "etsy",
    label: "Etsy mağazası",
    group: "Bağlantılar",
    run: async () => {
      const app = getAppCredentials();
      if (!app.keystring || !app.sharedSecret) return { status: "warn", detail: "Etsy uygulama anahtarları girilmedi (Mağaza Bağlantısı)." };
      if (!getTokens()?.refreshToken) return { status: "warn", detail: "Mağaza bağlanmadı." };
      const issues = configIssues();
      const shop = getShop();
      return issues.length
        ? { status: "warn", detail: `${shop?.shopName || "Bağlı"} · ${issues.join(" ")}` }
        : { status: "ok", detail: `${shop?.shopName} (#${shop?.shopId}) · varsayılanlar seçili` };
    }
  });

  registerDiagnosticCheck({
    id: "drive",
    label: "Google Drive",
    group: "Bağlantılar",
    run: async () => {
      const s = driveStatus();
      if (s.configured) return { status: "ok", detail: `${s.account?.email || "bağlı"} · kök klasör ${s.rootFolderId}` };
      return { status: "warn", detail: !s.hasClient ? "GOOGLE_CLIENT_ID / SECRET .env'de yok." : !s.hasToken ? "Hesap bağlanmadı." : "Kök klasör seçilmedi." };
    }
  });
}

// Entry point. The Etsy shield is installed BEFORE the rest of the app (and
// every library it imports) loads, which is why app.js is imported dynamically.
import { APP_MODE, isStudio } from "./config/env.js";
import { installEtsyShield, selfTestEtsyShield } from "./core/etsyShield.js";

if (isStudio) {
  installEtsyShield();
  const test = await selfTestEtsyShield();
  if (!test.ok) {
    console.error("[shield] Etsy kalkanı doğrulanamadı, studio modu güvenli değil. Sunucu açılmıyor.", test.probes);
    process.exit(1);
  }
  console.log("[shield] Etsy kalkanı aktif ve doğrulandı.");
}

console.log(`[boot] mode=${APP_MODE} platform=${process.platform} node=${process.version}`);
await import("./app.js");

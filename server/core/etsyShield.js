// Etsy shield — in studio mode (the Mac) every connection to Etsy is blocked
// at process level. IP isolation between the two shops is the reason this
// project exists, so we want "cannot happen", not "we'll be careful".
//
// Two layers:
//   1. global fetch → the URL hostname is checked.
//   2. dns.lookup / dns.promises.lookup → practically every Node connection
//      (net, http, https, undici) resolves the name first; refused there too.
// selfTestEtsyShield() proves both layers hold at boot.

import dns from "node:dns";

const BLOCKED_HOST = /(^|\.)([a-z0-9-]*etsy[a-z0-9-]*)\.[a-z.]+$/i;

let installed = false;
let lastSelfTest = null;

export class EtsyBlockedError extends Error {
  constructor(host) {
    super(`Etsy kalkanı: studio modunda "${host}" adresine bağlantı yasak.`);
    this.name = "EtsyBlockedError";
    this.code = "ETSY_BLOCKED";
  }
}

export function isBlockedHost(host) {
  if (!host) return false;
  return BLOCKED_HOST.test(String(host).trim().replace(/\.$/, ""));
}

function hostFromFetchInput(input) {
  try {
    if (typeof input === "string") return new URL(input).hostname;
    if (input instanceof URL) return input.hostname;
    if (input && typeof input.url === "string") return new URL(input.url).hostname;
  } catch {}
  return null;
}

export function installEtsyShield() {
  if (installed) return;
  installed = true;

  const originalFetch = globalThis.fetch;
  globalThis.fetch = function shieldedFetch(input, init) {
    const host = hostFromFetchInput(input);
    if (isBlockedHost(host)) return Promise.reject(new EtsyBlockedError(host));
    return originalFetch.call(this, input, init);
  };

  const originalLookup = dns.lookup;
  dns.lookup = function shieldedLookup(hostname, options, callback) {
    if (isBlockedHost(hostname)) {
      const cb = typeof options === "function" ? options : callback;
      const error = new EtsyBlockedError(hostname);
      process.nextTick(() => cb(error));
      return {};
    }
    return originalLookup.call(this, hostname, options, callback);
  };

  const originalPromiseLookup = dns.promises.lookup;
  dns.promises.lookup = function shieldedPromiseLookup(hostname, options) {
    if (isBlockedHost(hostname)) return Promise.reject(new EtsyBlockedError(hostname));
    return originalPromiseLookup.call(this, hostname, options);
  };
}

export function getShieldStatus() {
  return { installed, selfTest: lastSelfTest };
}

// Proves the shield holds without touching the network: a blocked request is
// rejected before DNS. If any probe gets through, boot is aborted.
export async function selfTestEtsyShield() {
  const probes = [];

  try {
    await fetch("https://api.etsy.com/v3/application/openapi-ping", { signal: AbortSignal.timeout(1) });
    probes.push({ layer: "fetch", ok: false });
  } catch (error) {
    probes.push({ layer: "fetch", ok: error?.code === "ETSY_BLOCKED" });
  }

  await new Promise((resolve) => {
    dns.lookup("www.etsy.com", (error) => {
      probes.push({ layer: "dns", ok: error?.code === "ETSY_BLOCKED" });
      resolve();
    });
  });

  try {
    await dns.promises.lookup("i.etsystatic.com");
    probes.push({ layer: "dns.promises", ok: false });
  } catch (error) {
    probes.push({ layer: "dns.promises", ok: error?.code === "ETSY_BLOCKED" });
  }

  lastSelfTest = { ok: probes.every((p) => p.ok), probes, at: new Date().toISOString() };
  return lastSelfTest;
}

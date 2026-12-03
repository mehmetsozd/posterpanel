// How products reach Etsy: as drafts (reviewed by hand) or straight to active,
// and whether the panel publishes new Drive arrivals by itself.

import { AppError } from "../../../core/errors.js";
import { getSetting, setSetting } from "../../../core/settings.js";
import { driveErrorMessage } from "../../shared/googleDrive.js";
import { listCatalog, syncCatalog } from "../catalog.js";

const DEFAULTS = { state: "draft", auto: false, intervalMinutes: 10 };
const TICK_MS = 60_000;

export function getPublishOptions() {
  return { ...DEFAULTS, ...(getSetting("publish.options") || {}), lastAuto: getSetting("publish.autoLast") || null };
}

export function savePublishOptions(input = {}) {
  const current = getPublishOptions();
  const next = { state: current.state, auto: current.auto, intervalMinutes: current.intervalMinutes };
  if (input.state !== undefined) {
    if (!["draft", "active"].includes(input.state)) throw new AppError("Yayın şekli draft ya da active olmalı.", 422);
    next.state = input.state;
  }
  if (input.auto !== undefined) next.auto = Boolean(input.auto);
  if (input.intervalMinutes !== undefined) {
    const minutes = Number(input.intervalMinutes);
    if (!Number.isInteger(minutes) || minutes < 2 || minutes > 720) throw new AppError("Kontrol aralığı 2–720 dakika arası olmalı.", 422);
    next.intervalMinutes = minutes;
  }
  setSetting("publish.options", next);
  return getPublishOptions();
}

// One round of auto-publish: refresh the catalog from Drive, queue everything
// that is ready and not on Etsy yet. Injected to avoid a circular import.
export async function runAutoPublish({ enqueueBulk, publishReadiness }) {
  const at = new Date().toISOString();
  try {
    const readiness = publishReadiness();
    if (!readiness.ready) {
      setSetting("publish.autoLast", { at, queued: 0, error: readiness.issues[0].text });
      return;
    }
    await syncCatalog();
    const ready = listCatalog().products.filter((p) => p.status === "ready").map((p) => p.code);
    const { jobs } = ready.length ? enqueueBulk(ready) : { jobs: [] };
    setSetting("publish.autoLast", { at, queued: jobs.length, error: null });
  } catch (error) {
    setSetting("publish.autoLast", { at, queued: 0, error: driveErrorMessage(error) });
  }
}

export function startAutoPublish(deps) {
  let running = false;
  const timer = setInterval(async () => {
    const options = getPublishOptions();
    if (!options.auto || running) return;
    const last = options.lastAuto?.at ? new Date(options.lastAuto.at).getTime() : 0;
    if (Date.now() - last < options.intervalMinutes * 60_000) return;
    running = true;
    try {
      await runAutoPublish(deps);
    } finally {
      running = false;
    }
  }, TICK_MS);
  timer.unref();
}

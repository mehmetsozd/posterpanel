import { Router } from "express";
import { AppError } from "../../../core/errors.js";
import { remixSettings, saveRemixSettings } from "./imageAi.js";
import { approveRemixes, createRemixes, deleteRemix, getRemix, listRemixes, regenerateRemix, remixCounts, remixFile, remixThumb } from "./remix.js";
import { listSources, sourceThumb } from "./sources.js";

export const remixRoutes = Router();

// ── Sources (poster-otomasyon archive, read-only) ───────────────────────────

remixRoutes.get("/sources", (req, res) => {
  const { q, bestSeller, setSize, orientation, state, scope, page, pageSize } = req.query;
  res.json(listSources({ q, bestSeller: bestSeller === "1", setSize, orientation, state, scope, page, pageSize }));
});

remixRoutes.get("/sources/:id/thumb/:position", async (req, res) => {
  res.set("Cache-Control", "private, max-age=86400");
  res.sendFile(await sourceThumb(req.params.id, req.params.position));
});

// ── Settings ────────────────────────────────────────────────────────────────

remixRoutes.get("/settings", (_req, res) => res.json(remixSettings()));
remixRoutes.put("/settings", (req, res) => res.json(saveRemixSettings(req.body || {})));

// ── Remixes ─────────────────────────────────────────────────────────────────

remixRoutes.get("/", (req, res) => {
  res.json({ remixes: listRemixes({ view: req.query.view || "open" }), counts: remixCounts() });
});

// { sourceIds: [], variation?, note? }
remixRoutes.post("/", (req, res) => {
  const { sourceIds, variation, note } = req.body || {};
  res.status(202).json({ remixes: createRemixes(sourceIds, { variation, note }) });
});

// { ids: [] } → products in one automation batch
remixRoutes.post("/approve", async (req, res) => {
  res.status(201).json(await approveRemixes(req.body?.ids));
});

remixRoutes.get("/:id", (req, res) => res.json({ remix: getRemix(req.params.id) }));

// { position?, variation?, note? }
remixRoutes.post("/:id/regenerate", (req, res) => {
  res.status(202).json({ remix: regenerateRemix(req.params.id, req.body || {}) });
});

remixRoutes.delete("/:id", async (req, res) => {
  await deleteRemix(req.params.id);
  res.status(204).end();
});

remixRoutes.get("/:id/file/:position", (req, res) => {
  res.set("Cache-Control", "private, max-age=3600");
  res.sendFile(remixFile(req.params.id, req.params.position), (error) => {
    if (error && !res.headersSent) throw new AppError("Dosya yok.", 404);
  });
});

remixRoutes.get("/:id/thumb/:position", async (req, res) => {
  res.set("Cache-Control", "private, max-age=3600");
  res.sendFile(await remixThumb(req.params.id, req.params.position));
});

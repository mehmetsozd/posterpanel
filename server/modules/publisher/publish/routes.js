import { Router } from "express";
import { enqueueBulk, enqueuePublish, publishReadiness } from "./publishJob.js";
import { getPublishOptions, runAutoPublish, savePublishOptions } from "./options.js";

export const publishRoutes = Router();

publishRoutes.get("/readiness", (_req, res) => res.json(publishReadiness()));

publishRoutes.get("/options", (_req, res) => res.json(getPublishOptions()));
publishRoutes.put("/options", (req, res) => res.json(savePublishOptions(req.body || {})));
// Runs one auto-publish round right now (same as the timer does).
publishRoutes.post("/auto/run", async (_req, res) => {
  await runAutoPublish({ enqueueBulk, publishReadiness });
  res.json(getPublishOptions());
});

publishRoutes.post("/bulk", (req, res) => res.status(202).json(enqueueBulk(req.body?.codes)));
publishRoutes.post("/:code", (req, res) => {
  res.status(202).json({ job: enqueuePublish(req.params.code, { force: Boolean(req.body?.force) }) });
});

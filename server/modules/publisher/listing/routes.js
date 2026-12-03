import fs from "node:fs/promises";
import path from "node:path";
import { Router } from "express";
import multer from "multer";
import { dataDir } from "../../../config/paths.js";
import { getFooter, saveFooter } from "../etsy/description.js";
import { getListingDetails, saveListingDetails } from "./details.js";
import { getPricing, importLegacy, resetPricing, savePricing } from "./pricing.js";
import { addStaticImage, listStaticImages, removeStaticImage, reorderStaticImages, staticImagePath } from "./staticImages.js";

const upload = multer({ dest: path.join(dataDir, "uploads"), limits: { fileSize: 20 * 1024 * 1024, files: 1 } });

export const listingSettingsRoutes = Router();

listingSettingsRoutes.get("/pricing", (_req, res) => res.json(getPricing()));
listingSettingsRoutes.put("/pricing", (req, res) => res.json(savePricing(req.body || {})));
listingSettingsRoutes.post("/pricing/import", (req, res) => res.json(importLegacy(req.body || {})));
listingSettingsRoutes.post("/pricing/reset", (_req, res) => res.json(resetPricing()));

listingSettingsRoutes.get("/static-images", (_req, res) => res.json({ images: listStaticImages() }));

listingSettingsRoutes.post("/static-images", upload.single("file"), async (req, res) => {
  try {
    res.status(201).json({ images: await addStaticImage(req.file) });
  } finally {
    if (req.file) await fs.rm(req.file.path, { force: true });
  }
});

listingSettingsRoutes.put("/static-images/order", (req, res) => res.json({ images: reorderStaticImages(req.body?.ids) }));
listingSettingsRoutes.delete("/static-images/:id", async (req, res) => res.json({ images: await removeStaticImage(req.params.id) }));
listingSettingsRoutes.get("/static-images/:id/file", (req, res) => res.sendFile(staticImagePath(req.params.id)));

listingSettingsRoutes.get("/description-footer", (_req, res) => res.json(getFooter()));
listingSettingsRoutes.put("/description-footer", (req, res) => {
  res.json(saveFooter({ text: req.body?.text, reset: Boolean(req.body?.reset) }));
});

listingSettingsRoutes.get("/details", (_req, res) => res.json(getListingDetails()));
listingSettingsRoutes.put("/details", (req, res) => res.json(saveListingDetails(req.body || {})));

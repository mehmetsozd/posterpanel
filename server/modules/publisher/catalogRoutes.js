import { Router } from "express";
import { catalogThumb, listCatalog, syncCatalog } from "./catalog.js";
import { driveErrorMessage } from "../shared/googleDrive.js";
import { AppError } from "../../core/errors.js";

export const catalogRoutes = Router();

catalogRoutes.get("/", (req, res) => {
  res.json(listCatalog({ q: req.query.q }));
});

catalogRoutes.post("/sync", async (_req, res) => {
  try {
    res.json(await syncCatalog());
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(driveErrorMessage(error), 502);
  }
});

catalogRoutes.get("/:code/thumb", async (req, res) => {
  res.set("Cache-Control", "private, max-age=86400");
  res.sendFile(await catalogThumb(req.params.code));
});

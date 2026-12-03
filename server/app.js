import fs from "node:fs";
import path from "node:path";
import express from "express";
import { APP_MODE, HOST, PORT, isPublisher, isStudio } from "./config/env.js";
import { distDir } from "./config/paths.js";
import { openBrowser } from "./core/openBrowser.js";
import { initializeDatabase } from "./db/database.js";
import { errorMiddleware } from "./core/errors.js";
import { sseHandler } from "./core/events.js";
import { startJobRunner } from "./core/jobQueue.js";
import { jobRoutes } from "./modules/system/jobRoutes.js";
import { systemRoutes } from "./modules/system/systemRoutes.js";
import { registerSystemJobs } from "./modules/system/diagnostics.js";

initializeDatabase();

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "2mb" }));

app.get("/api/events", sseHandler);
app.use("/api/system", systemRoutes);
app.use("/api/jobs", jobRoutes);
registerSystemJobs();

// Mode-specific modules are imported only in their own mode: studio never
// loads Etsy code, publisher never loads Photoshop code.
if (isStudio) {
  const { mountStudio } = await import("./modules/studio/index.js");
  await mountStudio(app);
}
if (isPublisher) {
  const { mountPublisher } = await import("./modules/publisher/index.js");
  await mountPublisher(app);
}

app.use("/api", (req, res) => {
  res.status(404).json({ message: `Route not found: ${req.method} ${req.originalUrl}` });
});

// Built UI (npm run build). In development Vite serves the UI and proxies /api.
if (fs.existsSync(path.join(distDir, "index.html"))) {
  app.use(express.static(distDir));
  app.get("/{*splat}", (_req, res) => res.sendFile(path.join(distDir, "index.html")));
}

app.use(errorMiddleware);

startJobRunner();

const panelUrl = `http://localhost:${PORT}`;
// Express 5 also calls this callback with the listen error; that case is
// handled by the "error" listener below.
const server = app.listen(PORT, HOST, (error) => {
  if (error) return;
  console.log(`[boot] ${APP_MODE} panel → ${panelUrl}`);
  if (process.env.OPEN_BROWSER === "1") openBrowser(panelUrl);
});

server.on("error", (error) => {
  if (error.code === "EADDRINUSE") {
    // Double-clicked the launcher while the panel is already running.
    console.log(`Panel zaten açık: ${panelUrl}`);
    if (process.env.OPEN_BROWSER === "1") openBrowser(panelUrl);
    process.exit(0);
  }
  throw error;
});

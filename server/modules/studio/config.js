import os from "node:os";
import path from "node:path";
import { readEnv } from "../../config/env.js";

// Studio reuses poster-otomasyon's Photoshop actions, mockup PSD library and
// video PSDs in place (read-only) instead of copying ~40 GB of assets.
export const posterRoot = path.resolve(readEnv("POSTER_OTOMASYON_ROOT", path.join(os.homedir(), "Desktop", "poster-otomasyon")));
export const posterStorageDir = path.join(posterRoot, "storage");
export const posterDatabasePath = path.join(posterRoot, "database.sqlite");

export const photoshop = {
  appName: readEnv("PHOTOSHOP_APP_NAME", "Adobe Photoshop 2026"),
  actionSet: readEnv("PHOTOSHOP_ACTION_SET", "Default Actions"),
  upscaleAction: readEnv("PHOTOSHOP_UPSCALE_ACTION", "UPSCALE_4K"),
  videoActionSet: readEnv("PHOTOSHOP_VIDEO_ACTION_SET", readEnv("PHOTOSHOP_ACTION_SET", "Default Actions")),
  videoAction: readEnv("PHOTOSHOP_VIDEO_ACTION", "ETSY_SAVE_VIDEO"),
  // The video action has its export folder baked in (poster-otomasyon/storage/temp);
  // we watch that folder for the rendered file.
  videoOutputDir: path.resolve(readEnv("PHOTOSHOP_VIDEO_OUTPUT_DIR", path.join(posterStorageDir, "temp")))
};

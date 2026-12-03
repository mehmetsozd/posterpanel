import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

export const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

dotenv.config({ path: path.join(rootDir, ".env"), quiet: true });

const MODES = ["studio", "publisher"];

export const APP_MODE = String(process.env.APP_MODE || "").trim().toLowerCase();
if (!MODES.includes(APP_MODE)) {
  throw new Error(`APP_MODE must be one of ${MODES.join(", ")} (got "${process.env.APP_MODE ?? ""}"). Check .env.`);
}

export const isStudio = APP_MODE === "studio";
export const isPublisher = APP_MODE === "publisher";

export const PORT = Number(process.env.PORT || 4330);
export const HOST = process.env.HOST || "127.0.0.1";

export function readEnv(name, fallback = "") {
  const value = process.env[name];
  return value === undefined || value === "" ? fallback : value;
}

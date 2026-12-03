import path from "node:path";
import { APP_MODE, rootDir } from "./env.js";

export { rootDir };
export const dataDir = path.join(rootDir, "data");
export const databasePath = path.join(dataDir, `${APP_MODE}.sqlite`);
export const workspaceDir = path.join(dataDir, "workspace");
export const distDir = path.join(rootDir, "dist");
export const migrationsDir = path.join(rootDir, "server", "db", "migrations");

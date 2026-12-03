import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { APP_MODE } from "../config/env.js";
import { dataDir, databasePath, migrationsDir } from "../config/paths.js";

let db = null;

export function getDb() {
  if (!db) throw new Error("Database is not initialized.");
  return db;
}

// Migrations live in migrations/common (both modes) and migrations/<mode>.
// Unlike poster-otomasyon (re-runs every file on every boot), each file runs
// exactly once and is recorded in schema_migrations, so non-additive changes
// are safe too.
export function initializeDatabase() {
  fs.mkdirSync(dataDir, { recursive: true });
  db = new DatabaseSync(databasePath);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);

  const applied = new Set(db.prepare("SELECT name FROM schema_migrations").all().map((r) => r.name));
  const pending = [];
  for (const scope of ["common", APP_MODE]) {
    const dir = path.join(migrationsDir, scope);
    if (!fs.existsSync(dir)) continue;
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
      const name = `${scope}/${file}`;
      if (!applied.has(name)) pending.push({ name, file: path.join(dir, file) });
    }
  }

  for (const migration of pending) {
    const sql = fs.readFileSync(migration.file, "utf8");
    db.exec("BEGIN");
    try {
      db.exec(sql);
      db.prepare("INSERT INTO schema_migrations (name) VALUES (?)").run(migration.name);
      db.exec("COMMIT");
      console.log(`[db] applied ${migration.name}`);
    } catch (error) {
      db.exec("ROLLBACK");
      throw new Error(`Migration ${migration.name} failed: ${error.message}`);
    }
  }

  return db;
}

export function parseJson(value, fallback = null) {
  if (value === null || value === undefined || value === "") return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

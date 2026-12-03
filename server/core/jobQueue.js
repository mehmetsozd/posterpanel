// Persistent job queue (SQLite) with per-lane concurrency.
//
// In poster-otomasyon every stage ran synchronously inside the HTTP request;
// a closed tab or timeout left the state ambiguous. Here a request only
// enqueues a job and returns; the job runs in its lane and streams progress
// over SSE.
//
// Lanes:
//   photoshop — 1 at a time. Photoshop has a single document stack; two JSX
//               scripts running together clobber each other's activeDocument.
//   io        — Drive upload/download, file scrubbing.
//   ai        — OpenAI image generation (remix); slow, safe to run two at once.
//   etsy      — Etsy API (publisher only). 1 at a time to stay rate-limit friendly.
//   system    — light work such as diagnostics.

import { getDb, parseJson } from "../db/database.js";
import { AppError } from "./errors.js";
import { publish } from "./events.js";

const LANE_CONCURRENCY = { photoshop: 1, io: 2, ai: 2, etsy: 1, system: 2 };
const PROGRESS_THROTTLE_MS = 150;

const handlers = new Map();
const runningByLane = new Map();
const controllers = new Map();
let started = false;

export function registerJobHandler(kind, { lane, run }) {
  if (!LANE_CONCURRENCY[lane]) throw new Error(`Unknown job lane: ${lane}`);
  handlers.set(kind, { lane, run });
}

export function toJobDto(row) {
  if (!row) return null;
  return {
    id: row.id,
    kind: row.kind,
    lane: row.lane,
    title: row.title,
    subjectType: row.subject_type,
    subjectId: row.subject_id,
    payload: parseJson(row.payload_json, {}),
    status: row.status,
    progress: row.progress,
    message: row.message,
    error: row.error,
    result: parseJson(row.result_json),
    attempts: row.attempts,
    createdAt: row.created_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at
  };
}

export function getJob(id) {
  return toJobDto(getDb().prepare("SELECT * FROM jobs WHERE id = ?").get(Number(id)));
}

export function listJobs({ status, subjectType, subjectId, limit = 50 } = {}) {
  const where = [];
  const params = [];
  if (status) {
    const list = String(status).split(",").filter(Boolean);
    where.push(`status IN (${list.map(() => "?").join(",")})`);
    params.push(...list);
  }
  if (subjectType) {
    where.push("subject_type = ?");
    params.push(subjectType);
  }
  if (subjectId) {
    where.push("subject_id = ?");
    params.push(String(subjectId));
  }
  const sql = `SELECT * FROM jobs ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY id DESC LIMIT ?`;
  params.push(Math.min(Math.max(Number(limit) || 50, 1), 500));
  return getDb().prepare(sql).all(...params).map(toJobDto);
}

export function enqueueJob({ kind, title, subjectType = null, subjectId = null, payload = {} }) {
  const handler = handlers.get(kind);
  if (!handler) throw new AppError(`Bu modda tanımlı olmayan iş türü: ${kind}`, 400);
  const info = getDb()
    .prepare(
      `INSERT INTO jobs (kind, lane, title, subject_type, subject_id, payload_json)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(kind, handler.lane, title, subjectType, subjectId == null ? null : String(subjectId), JSON.stringify(payload));
  const job = getJob(info.lastInsertRowid);
  publish("job", job);
  setImmediate(pump);
  return job;
}

export function retryJob(id) {
  const job = getJob(id);
  if (!job) throw new AppError("İş bulunamadı.", 404);
  if (job.status !== "failed" && job.status !== "cancelled") {
    throw new AppError("Sadece başarısız ya da iptal edilmiş işler yeniden denenebilir.", 409);
  }
  getDb()
    .prepare(
      `UPDATE jobs SET status = 'queued', progress = 0, message = NULL, error = NULL,
       result_json = NULL, started_at = NULL, finished_at = NULL WHERE id = ?`
    )
    .run(job.id);
  const updated = getJob(job.id);
  publish("job", updated);
  setImmediate(pump);
  return updated;
}

export function cancelJob(id) {
  const job = getJob(id);
  if (!job) throw new AppError("İş bulunamadı.", 404);
  if (job.status === "queued") {
    finish(job.id, "cancelled", { error: "İptal edildi." });
  } else if (job.status === "running") {
    // Handlers that watch the signal stop at a safe point. A running Photoshop
    // JSX cannot be interrupted; cancellation applies after the current step.
    controllers.get(job.id)?.abort();
  } else {
    throw new AppError("Bu iş zaten bitmiş.", 409);
  }
  return getJob(job.id);
}

export function startJobRunner() {
  if (started) return;
  started = true;
  // Jobs cut off by a restart are marked failed explicitly instead of being
  // left ambiguous; the operator can retry with one click.
  const interrupted = getDb()
    .prepare(
      `UPDATE jobs SET status = 'failed', error = 'Sunucu yeniden başladığı için yarıda kaldı.',
       finished_at = ? WHERE status = 'running' RETURNING id`
    )
    .all(new Date().toISOString());
  if (interrupted.length) console.warn(`[jobs] ${interrupted.length} yarım iş başarısız işaretlendi`);
  setImmediate(pump);
}

function pump() {
  const db = getDb();
  for (const [lane, limit] of Object.entries(LANE_CONCURRENCY)) {
    while ((runningByLane.get(lane) || 0) < limit) {
      const kinds = [...handlers].filter(([, h]) => h.lane === lane).map(([k]) => k);
      if (!kinds.length) break;
      const row = db
        .prepare(
          `SELECT * FROM jobs WHERE status = 'queued' AND lane = ?
           AND kind IN (${kinds.map(() => "?").join(",")}) ORDER BY id LIMIT 1`
        )
        .get(lane, ...kinds);
      if (!row) break;
      runJob(row);
    }
  }
}

function runJob(row) {
  const { lane, run } = handlers.get(row.kind);
  const db = getDb();
  runningByLane.set(lane, (runningByLane.get(lane) || 0) + 1);
  const controller = new AbortController();
  controllers.set(row.id, controller);

  db.prepare(
    "UPDATE jobs SET status = 'running', started_at = ?, attempts = attempts + 1, progress = 0 WHERE id = ?"
  ).run(new Date().toISOString(), row.id);
  publish("job", getJob(row.id));

  let lastEmit = 0;
  let lastMessage = null;
  const ctx = {
    job: toJobDto(row),
    payload: parseJson(row.payload_json, {}),
    signal: controller.signal,
    progress(fraction, message) {
      const clamped = Math.min(Math.max(Number(fraction) || 0, 0), 1);
      const now = Date.now();
      const nextMessage = message ?? lastMessage;
      db.prepare("UPDATE jobs SET progress = ?, message = ? WHERE id = ?").run(clamped, nextMessage, row.id);
      if (nextMessage !== lastMessage || now - lastEmit >= PROGRESS_THROTTLE_MS || clamped === 1) {
        lastEmit = now;
        lastMessage = nextMessage;
        publish("job", getJob(row.id));
      }
    },
    throwIfCancelled() {
      if (controller.signal.aborted) throw new AppError("İptal edildi.", 499);
    }
  };

  Promise.resolve()
    .then(() => run(ctx))
    .then(
      (result) => finish(row.id, "done", { result }),
      (error) => {
        const cancelled = controller.signal.aborted;
        if (!cancelled) console.warn(`[jobs] #${row.id} ${row.kind} failed: ${error?.message}`);
        finish(row.id, cancelled ? "cancelled" : "failed", { error: error?.message || String(error) });
      }
    )
    .finally(() => {
      controllers.delete(row.id);
      runningByLane.set(lane, runningByLane.get(lane) - 1);
      setImmediate(pump);
    });
}

function finish(id, status, { result = null, error = null } = {}) {
  getDb()
    .prepare(
      `UPDATE jobs SET status = ?, error = ?, result_json = ?, finished_at = ?,
       progress = CASE WHEN ? = 'done' THEN 1 ELSE progress END WHERE id = ?`
    )
    .run(status, error, result == null ? null : JSON.stringify(result), new Date().toISOString(), status, id);
  const job = getJob(id);
  publish("job", job);
  return job;
}

// Stage engine: prerequisites, job handlers and autopilot for the studio line.
//
//   upscale → export → mockups → video → content (AI or manual) → audit → drive
//
// Every job-driven stage is a `studio.<stage>` job. The handler wrapper keeps
// product_stages in sync with the job (queued → running → done/failed), and
// after each success autopilot (if on) enqueues the next runnable stage.

import { getDb } from "../../db/database.js";
import { AppError } from "../../core/errors.js";
import { subscribe } from "../../core/events.js";
import { enqueueJob, registerJobHandler } from "../../core/jobQueue.js";
import {
  getProduct,
  getStage,
  invalidateDownstream,
  setStage,
  updateProduct
} from "./products.js";
import { runUpscale, runExport, runMockups, runVideo } from "./stageRunners.js";
import { runAudit } from "./audit.js";
import { runContent } from "./ai/contentStage.js";
import { runDrivePush } from "./drivePush.js";
import { JOB_STAGES, canRun, finished } from "./rules.js";

export { JOB_STAGES };

export const STAGE_LABELS = {
  upscale: "Upscale",
  export: "Export",
  mockups: "Mockup render",
  video: "Video",
  content: "İçerik",
  audit: "İz denetimi",
  drive: "Drive'a gönderim"
};

const LANES = { upscale: "photoshop", export: "photoshop", mockups: "photoshop", video: "photoshop", content: "io", audit: "io", drive: "io" };
const RUNNERS = { upscale: runUpscale, export: runExport, mockups: runMockups, video: runVideo, content: runContent, audit: runAudit, drive: runDrivePush };

export function enqueueStage(code, stage, options = {}) {
  if (!JOB_STAGES.includes(stage)) throw new AppError(`Kuyruğa alınamayan aşama: ${stage}`, 400);
  const product = getProduct(code);
  const current = product.stages[stage];
  if (current.status === "queued" || current.status === "running") return product;
  const check = canRun(product, stage);
  if (!check.ok) throw new AppError(check.reason, 409);
  const job = enqueueJob({
    kind: `studio.${stage}`,
    title: `${STAGE_LABELS[stage]} · ${code}`,
    subjectType: "product",
    subjectId: code,
    payload: { code, ...options }
  });
  return setStage(code, stage, "queued", { error: null, jobId: job.id });
}

export function advanceAutopilot(code) {
  let product;
  try {
    product = getProduct(code);
  } catch {
    return;
  }
  if (!product.autopilot || product.archivedAt) return;
  const busy = JOB_STAGES.some((st) => ["queued", "running"].includes(product.stages[st].status));
  if (busy) return;
  for (const stage of JOB_STAGES) {
    const s = product.stages[stage];
    if (finished(s)) continue;
    if (s.status === "failed") return; // operator has to look at it
    if (!canRun(product, stage).ok) return; // waiting for input (mockups, content, style)
    enqueueStage(code, stage);
    return;
  }
  updateProduct(code, { autopilot: false }); // everything done
}

// Explicit skip toggles for optional stages.
export function setSkip(code, stage, skip) {
  const column = { upscale: "skipUpscale", video: "skipVideo" }[stage];
  if (!column) throw new AppError("Bu aşama atlanamaz.", 400);
  const current = getStage(code, stage);
  if (current.status === "queued" || current.status === "running") throw new AppError("Aşama çalışırken değiştirilemez.", 409);
  updateProduct(code, { [column]: skip });
  invalidateDownstream(code, stage);
  return setStage(code, stage, skip ? "skipped" : "pending");
}

export function registerStageJobs() {
  for (const stage of JOB_STAGES) {
    registerJobHandler(`studio.${stage}`, {
      lane: LANES[stage],
      run: async (ctx) => {
        const { code } = ctx.payload;
        invalidateDownstream(code, stage);
        setStage(code, stage, "running", { error: null, jobId: ctx.job.id });
        try {
          const meta = await RUNNERS[stage](ctx, getProduct(code));
          setStage(code, stage, "done", { meta: meta ?? null });
          setImmediate(() => advanceAutopilot(code));
          return meta;
        } catch (error) {
          setStage(code, stage, "failed", { error: error.message, ...(error.meta ? { meta: error.meta } : {}) });
          throw error;
        }
      }
    });
  }

  // A job cancelled while still queued never reaches the handler; put the
  // stage back to pending so the UI does not show it stuck in "queued".
  subscribe(({ type, data: job }) => {
    if (type !== "job" || job.subjectType !== "product" || job.status !== "cancelled") return;
    const stage = job.kind.replace(/^studio\./, "");
    const current = getStage(job.subjectId, stage);
    if (current && current.jobId === job.id && (current.status === "queued" || current.status === "running")) {
      setStage(job.subjectId, stage, "pending", { error: "İptal edildi." });
    }
  });
}

// After a restart, running jobs are marked failed by the queue; mirror that on
// stages and per-mockup rows so nothing stays "running" forever.
export function recoverInterruptedStages() {
  const db = getDb();
  db.prepare("UPDATE product_stages SET status = 'failed', error = 'Sunucu yeniden başladığı için yarıda kaldı.' WHERE status = 'running'").run();
  db.prepare("UPDATE product_mockups SET status = 'failed', error = 'Sunucu yeniden başladı.' WHERE status = 'running'").run();
}

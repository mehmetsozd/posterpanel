import { Router } from "express";
import { cancelJob, getJob, listJobs, retryJob } from "../../core/jobQueue.js";
import { AppError } from "../../core/errors.js";

export const jobRoutes = Router();

jobRoutes.get("/", (req, res) => {
  const { status, subjectType, subjectId, limit } = req.query;
  res.json({ jobs: listJobs({ status, subjectType, subjectId, limit }) });
});

jobRoutes.get("/:id", (req, res) => {
  const job = getJob(req.params.id);
  if (!job) throw new AppError("İş bulunamadı.", 404);
  res.json({ job });
});

jobRoutes.post("/:id/retry", (req, res) => {
  res.json({ job: retryJob(req.params.id) });
});

jobRoutes.post("/:id/cancel", (req, res) => {
  res.json({ job: cancelJob(req.params.id) });
});

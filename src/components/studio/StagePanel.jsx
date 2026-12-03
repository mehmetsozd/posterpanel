import { ExternalLink, LayoutGrid, Play, RotateCcw, Sparkles } from "lucide-react";
import { useJobs } from "../../lib/queries.js";
import { STAGE_META, formatUsage, studioApi, useProductMutation, useVideoStyles } from "../../lib/studio.js";
import { Button } from "../ui/Button.jsx";
import { CopyButton } from "../ui/CopyButton.jsx";
import { Switch, inputClass } from "../ui/controls.jsx";
import { ProgressBar, StatusIcon } from "../ui/Status.jsx";
import styles from "./StagePanel.module.css";

const MB = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

function summary(stage, meta) {
  if (!meta) return null;
  switch (stage) {
    case "upscale": return `${meta.pieces} parça büyütüldü`;
    case "export": return `${meta.ratios?.length} oran · JPG + PDF · ${meta.pieces} parça`;
    case "mockups": return `${meta.total} mockup hazır`;
    case "video": return meta.videos ? `${meta.videos.length} video · ${MB(meta.bytes)} · metadata temiz` : `MP4 · ${MB(meta.bytes)} · metadata temiz`;
    case "audit": return meta.findings?.length ? null : `${meta.files} dosya · ${MB(meta.totalBytes)} · iz yok`;
    case "content": return meta.source === "ai" ? `AI yazdı · ${meta.model} · ${formatUsage(meta.usage)}` : null;
    case "drive": return `v${meta.version} · ${meta.uploaded} yüklendi, ${meta.skipped} değişmemiş${meta.removed ? `, ${meta.removed} silindi` : ""}`;
    default: return null;
  }
}

const STATUS_FOR_ICON = { pending: "queued", queued: "queued", running: "running", done: "done", failed: "failed", skipped: "cancelled" };

export function StagePanel({ product, onEditContent, onPickMockups }) {
  const { data: jobs = [] } = useJobs();
  const run = useProductMutation(({ stage, force }) => studioApi.runStage(product.code, stage, force));
  const skip = useProductMutation(({ stage, value }) => studioApi.skip(product.code, stage, value));
  const patch = useProductMutation((body) => studioApi.patch(product.code, body));
  const { data: videoStyles } = useVideoStyles(product);
  const multi = product.kind === "multi";
  // Multi products use their images as uploaded: no upscale / export rows.
  const stages = Object.keys(STAGE_META).filter((stage) => !multi || (stage !== "upscale" && stage !== "export"));

  return (
    <ol className={styles.list}>
      {stages.map((stage) => {
        const s = product.stages[stage];
        const busy = s.status === "queued" || s.status === "running";
        const job = busy ? jobs.find((j) => j.id === s.jobId) : null;
        const isNext = product.next.stage === stage;
        const blockedReason = isNext && product.next.state === "blocked" ? product.next.reason : null;
        const detail = s.status === "failed" ? s.error : summary(stage, s.meta) || blockedReason;

        return (
          <li key={stage} className={`${styles.row} ${isNext ? styles.next : ""}`}>
            <StatusIcon status={STATUS_FOR_ICON[s.status]} />
            <div className={styles.body}>
              <div className={styles.titleLine}>
                <span className={styles.title}>{STAGE_META[stage].label}</span>
                {s.status === "skipped" && <span className={styles.muted}>atlandı</span>}
              </div>
              {detail && <p className={s.status === "failed" ? styles.error : styles.detail}>{detail}</p>}
              {stage === "audit" && s.meta?.findings?.length > 0 && (
                <ul className={styles.findings}>
                  {s.meta.findings.slice(0, 8).map((f, i) => (
                    <li key={i}><code>{f.file}</code> — {f.issue}</li>
                  ))}
                </ul>
              )}
              {stage === "drive" && s.meta?.folderUrl && (
                <div className={styles.linkRow}>
                  <a className={styles.link} href={s.meta.folderUrl} target="_blank" rel="noreferrer">
                    Drive klasörünü aç <ExternalLink size={12} aria-hidden="true" />
                  </a>
                  {s.meta.deliveryUrl && (
                    <CopyButton value={s.meta.deliveryUrl} label="Dijital teslim linkini kopyala" toastText="Teslim linki kopyalandı." />
                  )}
                </div>
              )}
              {busy && <ProgressBar value={job?.progress || 0} status={s.status} label={`${STAGE_META[stage].label} ilerlemesi`} />}
              {busy && job?.message && <p className={styles.detail}>{job.message}</p>}
            </div>

            <div className={styles.actions}>
              {stage === "video" && !multi && (product.setSize > 1 || product.orientation === "square") && (
                <select
                  className={`${inputClass} ${styles.select}`}
                  value={product.videoStyle || ""}
                  onChange={(e) => patch.mutate({ videoStyle: e.target.value || null })}
                  aria-label="Video stili"
                  disabled={busy || product.skipVideo}
                >
                  <option value="">Stil seç…</option>
                  {(videoStyles || []).map((v) => <option key={v.id} value={v.id}>{v.id}</option>)}
                </select>
              )}
              {(stage === "upscale" || stage === "video") && (
                <Switch
                  label="Atla"
                  checked={stage === "upscale" ? product.skipUpscale : product.skipVideo}
                  onChange={(value) => skip.mutate({ stage, value })}
                  disabled={busy}
                />
              )}
              {stage === "content" ? (
                <>
                  {product.aiAvailable && (
                    <Button
                      size="sm"
                      variant={isNext && product.next.state === "ready" ? "primary" : "subtle"}
                      icon={Sparkles}
                      disabled={busy || run.isPending}
                      onClick={() =>
                        (!product.content.title || window.confirm("Mevcut içerik AI'ın yazdıklarıyla değişecek. Devam edilsin mi?")) &&
                        run.mutate({ stage: "content" })
                      }
                    >
                      AI ile yaz
                    </Button>
                  )}
                  <Button size="sm" onClick={onEditContent}>Düzenle</Button>
                </>
              ) : stage === "mockups" && product.mockups.length === 0 ? (
                <Button size="sm" variant={isNext ? "primary" : "subtle"} icon={LayoutGrid} onClick={onPickMockups}>
                  Mockup seç
                </Button>
              ) : (
                s.status !== "skipped" && (
                  <Button
                    size="sm"
                    variant={isNext && product.next.state === "ready" ? "primary" : "subtle"}
                    icon={s.status === "done" || s.status === "failed" ? RotateCcw : Play}
                    onClick={() => run.mutate({ stage, force: stage === "mockups" && s.status === "done" })}
                    disabled={busy || run.isPending}
                  >
                    {s.status === "done" ? "Yeniden" : s.status === "failed" ? "Tekrar" : "Çalıştır"}
                  </Button>
                )
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

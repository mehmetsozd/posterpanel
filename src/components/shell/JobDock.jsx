import { ChevronUp, RotateCcw, Square, TerminalSquare } from "lucide-react";
import { useJobAction, useJobs } from "../../lib/queries.js";
import { MOD_KEY, duration, timeAgo } from "../../lib/format.js";
import { ProgressBar, StatusIcon } from "../ui/Status.jsx";
import styles from "./JobDock.module.css";

// The "workshop console": always-visible strip summarising background work,
// expandable into the full live job list.
export function JobDock({ open, onToggle }) {
  const { data: jobs = [] } = useJobs();
  const running = jobs.filter((j) => j.status === "running");
  const queued = jobs.filter((j) => j.status === "queued").length;
  const failed = jobs.filter((j) => j.status === "failed").length;
  const head = running[0];

  return (
    <>
      {open && (
        <section className={styles.panel} aria-label="İş konsolu">
          {jobs.length === 0 ? (
            <p className={styles.empty}>Henüz iş yok. Photoshop, Drive ve Etsy işleri burada canlı akar.</p>
          ) : (
            <ol className={styles.list}>
              {jobs.map((job) => (
                <JobRow key={job.id} job={job} />
              ))}
            </ol>
          )}
        </section>
      )}

      <button
        type="button"
        className={styles.bar}
        onClick={onToggle}
        aria-expanded={open}
        title={`İş konsolu (${MOD_KEY}J)`}
      >
        <TerminalSquare size={15} aria-hidden="true" className={styles.barIcon} />
        {head ? (
          <span className={styles.headJob}>
            <StatusIcon status="running" size={14} />
            <span className={styles.headTitle}>{head.title}</span>
            {head.message && <span className={styles.headMessage}>{head.message}</span>}
            <span className={styles.headProgress}>
              <ProgressBar value={head.progress} label={head.title} />
            </span>
          </span>
        ) : (
          <span className={styles.idle}>Boşta — çalışan iş yok</span>
        )}
        <span className={styles.counts}>
          {running.length > 0 && <span>{running.length} çalışıyor</span>}
          {queued > 0 && <span>{queued} sırada</span>}
          {failed > 0 && <span className={styles.failed}>{failed} hata</span>}
        </span>
        <ChevronUp size={16} aria-hidden="true" className={open ? styles.chevronOpen : styles.chevron} />
      </button>
    </>
  );
}

function JobRow({ job }) {
  const action = useJobAction();
  const canRetry = job.status === "failed" || job.status === "cancelled";
  const canCancel = job.status === "queued" || job.status === "running";
  const when = job.status === "running" ? duration(job.startedAt) : timeAgo(job.finishedAt || job.createdAt);

  return (
    <li className={styles.row}>
      <StatusIcon status={job.status} />
      <span className={styles.id}>#{job.id}</span>
      <div className={styles.body}>
        <div className={styles.line}>
          <span className={styles.title}>{job.title}</span>
          <span className={styles.lane}>{job.lane}</span>
        </div>
        {(job.error || job.message) && (
          <p className={job.error ? styles.error : styles.message}>{job.error || job.message}</p>
        )}
        {(job.status === "running" || job.status === "queued") && (
          <ProgressBar value={job.progress} status={job.status} label={job.title} />
        )}
      </div>
      <span className={styles.when}>{when}</span>
      <div className={styles.actions}>
        {canRetry && (
          <button
            type="button"
            className={styles.iconButton}
            onClick={() => action.mutate({ id: job.id, action: "retry" })}
            aria-label={`#${job.id} işini yeniden dene`}
            title="Yeniden dene"
          >
            <RotateCcw size={14} aria-hidden="true" />
          </button>
        )}
        {canCancel && (
          <button
            type="button"
            className={styles.iconButton}
            onClick={() => action.mutate({ id: job.id, action: "cancel" })}
            aria-label={`#${job.id} işini iptal et`}
            title="İptal et"
          >
            <Square size={12} aria-hidden="true" />
          </button>
        )}
      </div>
    </li>
  );
}

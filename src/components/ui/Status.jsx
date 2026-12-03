import { CircleCheck, CircleDashed, CircleSlash, CircleX, LoaderCircle, TriangleAlert } from "lucide-react";
import styles from "./Status.module.css";

const STATUS = {
  ok: { icon: CircleCheck, label: "Tamam" },
  done: { icon: CircleCheck, label: "Bitti" },
  warn: { icon: TriangleAlert, label: "Uyarı" },
  fail: { icon: CircleX, label: "Hata" },
  failed: { icon: CircleX, label: "Başarısız" },
  running: { icon: LoaderCircle, label: "Çalışıyor" },
  queued: { icon: CircleDashed, label: "Sırada" },
  cancelled: { icon: CircleSlash, label: "İptal" }
};

// Icon + color + (screen-reader) text, never color alone.
export function StatusIcon({ status, size = 16, showLabel = false }) {
  const meta = STATUS[status] || STATUS.queued;
  const Icon = meta.icon;
  return (
    <span className={`${styles.status} ${styles[status] || ""}`} title={meta.label}>
      <Icon size={size} aria-hidden="true" className={status === "running" ? styles.spin : undefined} />
      {showLabel ? <span>{meta.label}</span> : <span className="visually-hidden">{meta.label}</span>}
    </span>
  );
}

export function ProgressBar({ value, status = "running", label }) {
  const pct = Math.round(Math.min(Math.max(value || 0, 0), 1) * 100);
  return (
    <div
      className={`${styles.track} ${styles[`track_${status}`] || ""}`}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      aria-label={label}
    >
      <div className={styles.fill} style={{ width: `${pct}%` }} />
    </div>
  );
}

import { ExternalLink, RotateCcw, Send } from "lucide-react";
import { usePublish } from "../../lib/publisher.js";
import { Button } from "../ui/Button.jsx";
import { Badge } from "../ui/controls.jsx";
import { ProgressBar } from "../ui/Status.jsx";
import styles from "./PublishAction.module.css";

// The Etsy column of a catalog row: send / progress / error / published.
export function PublishAction({ product, job, blocker }) {
  const publish = usePublish();
  const active = job && (job.status === "queued" || job.status === "running");
  const failed = job && job.status === "failed" && !active;
  const p = product.publish;

  if (active) {
    return (
      <div className={styles.progress}>
        <ProgressBar value={job.progress} status={job.status} label={`${product.code} yayınlanıyor`} />
        <span className={styles.message}>{job.status === "queued" ? "Sırada…" : job.message || "Başlıyor…"}</span>
      </div>
    );
  }

  if (p) {
    return (
      <div className={styles.published}>
        <a className={styles.link} href={p.editUrl || p.listingUrl} target="_blank" rel="noreferrer">
          Etsy'de düzenle <ExternalLink size={12} aria-hidden="true" />
        </a>
        {p.warnings.length > 0 && (
          <Badge tone="warn" title={p.warnings.join("\n")}>
            {p.warnings.length} uyarı
          </Badge>
        )}
        {p.outdated && (
          <Button
            size="sm"
            variant="ghost"
            icon={RotateCcw}
            disabled={Boolean(blocker) || publish.isPending}
            title="Ürün Mac'te güncellenip yeniden gönderildi"
            onClick={() =>
              window.confirm(
                `${product.code} için yeni bir Etsy taslağı oluşturulsun mu?\nEski listing (#${p.listingId}) silinmez; Etsy'den kendin silebilirsin.`
              ) && publish.mutate({ code: product.code, force: true })
            }
          >
            Yeniden oluştur
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className={styles.send}>
      {failed && (
        <span className={styles.error} title={job.error}>
          {job.error}
        </span>
      )}
      <Button
        size="sm"
        variant={failed ? "subtle" : "primary"}
        icon={failed ? RotateCcw : Send}
        disabled={Boolean(blocker) || publish.isPending}
        title={blocker || undefined}
        onClick={() => publish.mutate({ code: product.code })}
      >
        {failed ? "Tekrar dene" : "Etsy'ye gönder"}
      </Button>
    </div>
  );
}

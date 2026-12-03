import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ExternalLink, Link2, RefreshCw, Search, Send, TriangleAlert } from "lucide-react";
import { PRICE_KEY_LABELS, useBulkPublish, useCatalog, useCatalogSync, usePublishOptions, usePublishReadiness } from "../../lib/publisher.js";
import { useJobs } from "../../lib/queries.js";
import { timeAgo } from "../../lib/format.js";
import { ORIENTATION_LABELS } from "../../lib/studio.js";
import { Button } from "../../components/ui/Button.jsx";
import { CopyButton } from "../../components/ui/CopyButton.jsx";
import { Badge, Segmented, inputClass } from "../../components/ui/controls.jsx";
import { PublishAction } from "../../components/publisher/PublishAction.jsx";
import page from "../../components/ui/Page.module.css";
import styles from "./LaunchPage.module.css";

const FILTERS = [
  { value: "all", label: "Hepsi" },
  { value: "ready", label: "Yayına hazır" },
  { value: "published", label: "Etsy'de" }
];

// Catalog of every product the studio pushed to Drive: find a product by its
// SKU (= product code), hand a digital-download buyer the Drive link, and send
// products to Etsy (as drafts or live listings, see Etsy Config › Yayın).
export function LaunchPage() {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const { data, isLoading } = useCatalog(query);
  const sync = useCatalogSync();
  const { data: readiness } = usePublishReadiness();
  const { data: jobs = [] } = useJobs();
  const bulk = useBulkPublish();
  const { data: options } = usePublishOptions();
  const goesLive = options?.state === "active";
  const all = data?.products || [];
  const searching = query.trim().length > 0;

  // Latest publish job per product (jobs are sorted newest first).
  const jobByCode = useMemo(() => {
    const map = new Map();
    for (const job of jobs) if (job.kind === "etsy.publish" && !map.has(job.subjectId)) map.set(job.subjectId, job);
    return map;
  }, [jobs]);

  const blockerFor = (p) => {
    if (readiness && !readiness.ready) return readiness.issues[0].text;
    if (readiness?.emptyTables.includes(p.priceKey)) return `${PRICE_KEY_LABELS[p.priceKey]} fiyat tablosu boş (Etsy Config › Fiyatlar).`;
    return null;
  };
  const isBusy = (p) => ["queued", "running"].includes(jobByCode.get(p.code)?.status);
  const products = all.filter((p) => filter === "all" || p.status === filter);
  const sendable = all.filter((p) => p.status === "ready" && !isBusy(p) && !blockerFor(p));

  useEffect(() => {
    sync.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className={page.page}>
      {options && (
        <p className={styles.meta}>
          Yayın şekli: <strong>{goesLive ? "doğrudan yayına al" : "taslak"}</strong> · Otomatik yayın: <strong>{options.auto ? `açık (${options.intervalMinutes} dk'da bir)` : "kapalı"}</strong>
          {options.lastAuto?.at ? ` · son kontrol ${timeAgo(options.lastAuto.at)}${options.lastAuto.error ? ` — ${options.lastAuto.error}` : options.lastAuto.queued ? ` — ${options.lastAuto.queued} ürün sıraya alındı` : ""}` : ""} ·{" "}
          <Link to="/etsy?sekme=yayin">Değiştir</Link>
        </p>
      )}
      <div className={styles.toolbar}>
        <div className={styles.search}>
          <Search size={16} aria-hidden="true" />
          <input
            className={inputClass}
            type="search"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="SKU yaz (ör. 3GW6EW) ya da başlık / tag ara"
            aria-label="Ürün ara"
          />
        </div>
        <Button icon={RefreshCw} onClick={() => sync.mutate()} disabled={sync.isPending}>
          {sync.isPending ? "Drive okunuyor…" : "Drive'dan yenile"}
        </Button>
        <span className={styles.meta}>
          {data?.total ?? 0} ürün{data?.syncedAt ? ` · güncellendi ${timeAgo(data.syncedAt)}` : ""}
        </span>
      </div>

      {readiness && !readiness.ready && (
        <div className={styles.blocked} role="status">
          <TriangleAlert size={16} aria-hidden="true" />
          <div>
            <strong>Etsy'ye gönderim için eksikler var:</strong>
            <ul>
              {readiness.issues.map((issue) => (
                <li key={issue.text}>
                  {issue.text} <Link to={issue.to}>Düzelt</Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <div className={styles.toolbar}>
        <Segmented
          label="Filtre"
          size="sm"
          value={filter}
          onChange={setFilter}
          options={FILTERS.map((f) => ({ ...f, count: f.value === "all" ? all.length : all.filter((p) => p.status === f.value).length }))}
        />
        <span className={styles.spacer} />
        {sendable.length > 0 && (
          <Button
            icon={Send}
            disabled={bulk.isPending}
            onClick={() =>
              window.confirm(`${sendable.length} ürün Etsy'de ${goesLive ? "DOĞRUDAN YAYINA alınsın" : "taslak olarak oluşturulsun"} mu? Sırayla, tek tek işlenir.`) &&
              bulk.mutate(sendable.map((p) => p.code))
            }
          >
            Hazır olanların hepsini gönder ({sendable.length})
          </Button>
        )}
      </div>

      {sync.error && (
        <div className={page.placeholder}>
          <p>{sync.error.message}</p>
          {sync.error.status === 409 && <Link to="/sistem">Drive bağlantısını Sistem sayfasından yap</Link>}
        </div>
      )}

      {isLoading ? (
        <p className={styles.meta}>Yükleniyor…</p>
      ) : products.length === 0 ? (
        !sync.error && (
          <div className={page.placeholder}>
            <p>
              {searching
                ? `"${query.trim()}" ile eşleşen ürün yok.`
                : all.length
                  ? "Bu filtrede ürün yok."
                  : "Drive'da henüz ürün yok. Stüdyo'dan gönderilen ürünler burada görünür."}
            </p>
          </div>
        )
      ) : (
        <ul className={`${page.panel} ${styles.list}`}>
          {products.map((p) => (
            <li key={p.code} className={`${styles.row} ${searching && p.code === query.trim().toUpperCase() ? styles.exact : ""}`}>
              <div className={styles.thumb}>{p.thumbUrl && <img src={p.thumbUrl} alt="" loading="lazy" onError={(e) => (e.currentTarget.style.visibility = "hidden")} />}</div>
              <div className={styles.identity}>
                <div className={styles.codeLine}>
                  <span className={styles.code}>{p.code}</span>
                  <CopyButton value={p.code} label="" variant="ghost" toastText={`SKU ${p.code} kopyalandı.`} />
                </div>
                <span className={styles.title}>{p.title || "Başlıksız"}</span>
                <span className={styles.badges}>
                  <Badge>{ORIENTATION_LABELS[p.orientation]}</Badge>
                  {p.setSize > 1 && <Badge>{p.setSize}'li set</Badge>}
                  <Badge>
                    {p.images} görsel{p.videos ? ` + ${p.videos > 1 ? `${p.videos} video` : "video"}` : ""}
                  </Badge>
                  {p.status === "published" ? (
                    <Badge tone="ok">{p.publish?.state === "active" ? "Etsy'de yayında" : "Etsy'de taslak"}</Badge>
                  ) : (
                    <Badge tone="accent">Yayına hazır</Badge>
                  )}
                  {p.publish?.outdated && <Badge tone="warn">Mac'te güncellendi</Badge>}
                </span>
              </div>
              <div className={styles.actions}>
                <PublishAction product={p} job={jobByCode.get(p.code)} blocker={blockerFor(p)} />
                <CopyButton value={p.deliveryUrl} label="Teslim linki" icon={Link2} toastText={`${p.code} teslim linki kopyalandı.`} />
                <a className={styles.link} href={p.folderUrl} target="_blank" rel="noreferrer">
                  Drive <ExternalLink size={12} aria-hidden="true" />
                </a>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

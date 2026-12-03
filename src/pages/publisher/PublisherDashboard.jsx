import { useEffect } from "react";
import { Link } from "react-router-dom";
import { CircleCheck, FileText, PackageCheck, RefreshCw, Rocket, Send, Store, TriangleAlert } from "lucide-react";
import { useOverview } from "../../lib/flow.js";
import { timeAgo } from "../../lib/format.js";
import { useCatalogSync } from "../../lib/publisher.js";
import { Button } from "../../components/ui/Button.jsx";
import { Callout, Card, Chip, Empty, Page, PageHead, Stat } from "../../components/kit.jsx";
import styles from "./PublisherDashboard.module.css";

export function PublisherDashboard() {
  const { data } = useOverview("publisher");
  const sync = useCatalogSync();

  useEffect(() => {
    sync.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!data) return <p className="k-muted">Yükleniyor…</p>;
  const { counts, readiness, options, shop, recent, syncedAt } = data;

  return (
    <Page>
      <PageHead
        title={shop?.shopName ? `${shop.shopName}` : "Yayın paneli"}
        sub="Mac'te hazırlanıp Drive'a gönderilen ürünler burada Etsy'ye çıkar. Bu makine Etsy ile konuşan tek makinedir."
      >
        <Button icon={RefreshCw} onClick={() => sync.mutate()} disabled={sync.isPending}>
          {sync.isPending ? "Drive okunuyor…" : "Drive'dan yenile"}
        </Button>
        <Button as={Link} to="/urunler" variant="primary" icon={Send}>
          Ürünlere git
        </Button>
      </PageHead>

      {readiness.ready ? (
        <Callout tone="ok" icon={CircleCheck}>
          <strong>Yayına hazır.</strong> Yayın şekli: {options.state === "active" ? "doğrudan yayına al" : "taslak"} · Otomatik yayın: {options.auto ? `açık, ${options.intervalMinutes} dakikada bir` : "kapalı"}.{" "}
          <Link to="/etsy?sekme=yayin" className="k-link">Değiştir</Link>
        </Callout>
      ) : (
        <Callout tone="warn" icon={TriangleAlert}>
          <strong>Etsy'ye gönderim için eksikler var:</strong>
          <ul className={styles.issues}>
            {readiness.issues.map((issue) => (
              <li key={issue.text}>
                {issue.text} <Link to={issue.to} className="k-link">Düzelt</Link>
              </li>
            ))}
          </ul>
        </Callout>
      )}

      <div className="k-stats">
        <Stat as={Link} to="/urunler" label="Yayına hazır" value={counts.ready} hint="Drive'da, henüz Etsy'de değil" icon={PackageCheck} tone={counts.ready ? "accent" : undefined} />
        <Stat as={Link} to="/urunler" label="Etsy'de taslak" value={counts.draft} hint="Kontrol edip yayına alınacak" icon={FileText} />
        <Stat as={Link} to="/urunler" label="Etsy'de yayında" value={counts.live} hint="Panelden doğrudan yayınlananlar" icon={Rocket} tone="ok" />
        <Stat as={Link} to="/urunler" label="Güncellenmiş" value={counts.outdated} hint="Mac'te değişti, yeniden oluşturulabilir" icon={RefreshCw} tone={counts.outdated ? "warn" : undefined} />
        <Stat label="Katalog" value={counts.total} hint={syncedAt ? `Drive ${timeAgo(syncedAt)} okundu` : "Drive henüz okunmadı"} icon={Store} />
      </div>

      <Card title="Son gelenler" actions={<Link to="/urunler" className="k-link">Hepsi</Link>} pad={false}>
        {recent.length === 0 ? (
          <div className={styles.empty}>
            <Empty icon={PackageCheck} title="Drive'da henüz ürün yok">
              Mac'teki stüdyo panelinde otomasyonu tamamlanan ürünler buraya düşer.
            </Empty>
          </div>
        ) : (
          <ul className={styles.recent}>
            {recent.map((p) => (
              <li key={p.code}>
                <span className={styles.thumb}>{p.thumbUrl && <img src={p.thumbUrl} alt="" loading="lazy" onError={(e) => (e.currentTarget.style.visibility = "hidden")} />}</span>
                <span className={styles.body}>
                  <strong className="k-mono">{p.code}</strong>
                  <span className={styles.title}>{p.title || "Başlıksız"}</span>
                </span>
                <span className="k-faint">{p.pushedAt ? timeAgo(p.pushedAt) : ""}</span>
                {p.publish ? <Chip tone="ok">{p.publish.state === "active" ? "Yayında" : "Taslak"}</Chip> : <Chip tone="accent">Yayına hazır</Chip>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </Page>
  );
}

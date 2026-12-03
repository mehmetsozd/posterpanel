import { useEffect } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, CircleAlert, CloudUpload, Hammer, KeyRound, LayoutGrid, Send, Sparkles, Star, TriangleAlert, Wand2 } from "lucide-react";
import { useOverview } from "../../lib/flow.js";
import { timeAgo } from "../../lib/format.js";
import { studioApi } from "../../lib/studio.js";
import { Button } from "../../components/ui/Button.jsx";
import { Callout, Card, Chip, Empty, Page, Progress, Stat } from "../../components/kit.jsx";
import { batchTitle } from "./AutomationPage.jsx";
import styles from "./StudioDashboard.module.css";

export function StudioDashboard() {
  const { data, isLoading } = useOverview("studio");

  // Pick up what the Windows machine published since the last visit.
  useEffect(() => {
    studioApi.syncPublishStatus(false).catch(() => {});
  }, []);

  if (isLoading || !data) return <p className="k-muted">Yükleniyor…</p>;
  const { counts, states, remix, published, batches, attention, connections } = data;
  const openBatches = batches.filter((b) => b.summary.sent + b.summary.archived < b.summary.total);
  const remixBusy = remix.queued + remix.generating;

  return (
    <Page>
      <section className={styles.hero}>
        <div>
          <p className="k-eyebrow">Stüdyo · Mac</p>
          <h1>Bugün ne üretiyoruz?</h1>
          <p className="k-sub">Tasarım yükle ya da arşivdeki bir ürünün yeni versiyonunu ürettir; mockup'ları seç, gerisi Drive'a kadar kendiliğinden ilerler.</p>
        </div>
        <div className={styles.heroActions}>
          <Link to="/otomasyon" className={styles.heroCard} data-tone="accent">
            <span className={styles.heroIcon}><Wand2 size={20} aria-hidden="true" /></span>
            <strong>Tasarım yükle</strong>
            <span>Tekli, 2'li ya da 3'lü — tam otomasyon</span>
            <ArrowRight size={16} aria-hidden="true" className={styles.heroArrow} />
          </Link>
          <Link to="/remix" className={styles.heroCard}>
            <span className={styles.heroIcon}><Sparkles size={20} aria-hidden="true" /></span>
            <strong>Arşivden remix üret</strong>
            <span>Satan ürünlerin yeni versiyonu</span>
            <ArrowRight size={16} aria-hidden="true" className={styles.heroArrow} />
          </Link>
        </div>
      </section>

      {(!connections.drive || !connections.ai) && (
        <Callout tone="warn" icon={KeyRound} action={<Button as={Link} to="/sistem" size="sm">Sistem'e git</Button>}>
          <strong>Kurulum eksik:</strong>{" "}
          {[!connections.drive && "Google Drive bağlı değil (ürünler Windows'a gidemez)", !connections.ai && "OpenAI anahtarı yok (AI içerik ve remix çalışmaz)"].filter(Boolean).join(" · ")}
        </Callout>
      )}

      <div className="k-stats">
        <Stat as={Link} to="/otomasyon" label="Seçim bekleyen" value={states.setup} hint="Mockup ya da video stili seçilecek" icon={LayoutGrid} tone={states.setup ? "warn" : undefined} />
        <Stat as={Link} to="/urunler" label="Üretimde" value={counts.active} hint={states.running ? `${states.running} tanesi şu an işleniyor` : "Henüz Drive'a gitmemiş"} icon={Hammer} tone="accent" />
        <Stat as={Link} to="/urunler?gorunum=sent" label="Drive'da" value={counts.sent} hint="Yayın makinesine teslim edildi" icon={CloudUpload} tone="ok" />
        <Stat
          as={Link}
          to="/urunler?gorunum=sent"
          label="Etsy'de"
          value={published.total}
          hint={published.syncedAt ? `${published.live} yayında · ${published.total - published.live} taslak · ${timeAgo(published.syncedAt)} okundu` : "Yayın kayıtları henüz okunmadı"}
          icon={Send}
        />
        <Stat as={Link} to="/remix?sekme=inceleme" label="Remix incelemede" value={remix.ready} hint={remixBusy ? `${remixBusy} tanesi üretiliyor` : `${remix.approved} onaylandı`} icon={Sparkles} tone={remix.ready ? "accent" : undefined} />
        <Stat as={Link} to="/urunler?gorunum=bestseller" label="Best seller" value={counts.bestseller} hint="Yıldızladığın ürünler" icon={Star} />
      </div>

      <div className={styles.columns}>
        <Card title="Devam eden otomasyonlar" actions={<Link to="/otomasyon" className="k-link">Hepsi</Link>} pad={false}>
          {openBatches.length === 0 ? (
            <div className={styles.cardEmpty}>
              <Empty icon={Wand2} title="Çalışan otomasyon yok">
                Yeni bir parti başlattığında ilerlemesi burada görünür.
              </Empty>
            </div>
          ) : (
            <ul className={styles.batches}>
              {openBatches.map((batch) => (
                <li key={batch.id}>
                  <Link to={`/otomasyon/${batch.id}`} className={styles.batch}>
                    <span className={styles.batchThumbs} aria-hidden="true">
                      {batch.thumbs.slice(0, 3).map((url) => (
                        <img key={url} src={url} alt="" loading="lazy" />
                      ))}
                    </span>
                    <span className={styles.batchBody}>
                      <span className="k-row k-row--nowrap">
                        <strong>{batchTitle(batch)}</strong>
                        <span className="k-faint">{batch.summary.total} ürün</span>
                        <span className="k-spacer" />
                        {batch.summary.setup > 0 && <Chip tone="warn">{batch.summary.setup} seçim</Chip>}
                        {batch.summary.failed > 0 && <Chip tone="fail">{batch.summary.failed} hata</Chip>}
                        <span className="k-faint">%{Math.round(batch.summary.progress * 100)}</span>
                      </span>
                      <Progress value={batch.summary.progress} label="Parti ilerlemesi" />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Dikkat isteyenler" pad={false}>
          {attention.length === 0 ? (
            <div className={styles.cardEmpty}>
              <Empty icon={CircleAlert} title="Hata yok">
                Bir aşama başarısız olursa ürün burada listelenir.
              </Empty>
            </div>
          ) : (
            <ul className={styles.attention}>
              {attention.map((item) => (
                <li key={item.code}>
                  <Link to={`/urunler/${item.code}`} className={styles.attentionRow}>
                    {item.thumbUrl && <img src={item.thumbUrl} alt="" loading="lazy" />}
                    <span className={styles.attentionBody}>
                      <span className="k-row k-row--nowrap">
                        <strong className="k-mono">{item.code}</strong>
                        <Chip tone="fail" icon={TriangleAlert}>{item.stageLabel}</Chip>
                      </span>
                      <span className={styles.attentionError}>{item.error}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </Page>
  );
}

import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, CircleCheck, CloudUpload, FolderOpen, Images, LayoutGrid, Pause, Play, Sparkles, TriangleAlert, Wand2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { batchApi, flowKeys, useAction, useBatch, useBatches } from "../../lib/flow.js";
import { timeAgo } from "../../lib/format.js";
import { Button } from "../../components/ui/Button.jsx";
import { Callout, Card, Chip, Empty, Page, PageHead, Progress } from "../../components/kit.jsx";
import { NewBatch } from "../../components/automation/NewBatch.jsx";
import { MockupWizard } from "../../components/automation/MockupWizard.jsx";
import { BatchBoard } from "../../components/automation/BatchBoard.jsx";
import styles from "../../components/automation/automation.module.css";

const SOURCE_LABELS = { upload: "Yükleme", remix: "Remix", selection: "Seçim" };
const dateFormat = new Intl.DateTimeFormat("tr", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export const batchTitle = (batch) => `${SOURCE_LABELS[batch.source] || "Parti"} · ${dateFormat.format(new Date(batch.createdAt))}`;

export function AutomationPage() {
  const { batchId } = useParams();
  return batchId ? <BatchView key={batchId} batchId={batchId} /> : <AutomationHome />;
}

// ── Home: start a new run, see the recent ones ──────────────────────────────

function AutomationHome() {
  const navigate = useNavigate();
  const { data: batches = [], isLoading } = useBatches();
  const open = batches.filter((b) => b.summary.sent + b.summary.archived < b.summary.total);
  const finished = batches.filter((b) => b.summary.sent + b.summary.archived >= b.summary.total);

  return (
    <Page>
      <PageHead
        title="Otomasyon"
        sub="Tasarımları bırak, her ürün için mockup'ları seç, gerisini panel yapsın: upscale → export → mockup → video → AI içerik → iz denetimi → Drive. Windows paneli Drive'dan alıp Etsy'de yayınlar."
      >
        <Button as={Link} to="/remix" icon={Sparkles}>
          Arşivden remix üret
        </Button>
      </PageHead>

      <Card title="Yeni otomasyon">
        <NewBatch onCreated={(id) => navigate(`/otomasyon/${id}`)} />
      </Card>

      <section className="k-stack">
        <h2>Devam eden partiler</h2>
        {isLoading ? (
          <p className="k-muted">Yükleniyor…</p>
        ) : open.length === 0 ? (
          <Empty icon={Wand2} title="Devam eden otomasyon yok">
            Yukarıya tasarım bırakarak ya da Ürünler sayfasında ürün seçip “Otomasyona al” diyerek başlat.
          </Empty>
        ) : (
          <ul className={styles.batchList}>
            {open.map((batch) => (
              <li key={batch.id}>
                <BatchRow batch={batch} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {finished.length > 0 && (
        <section className="k-stack">
          <h2>Tamamlananlar</h2>
          <ul className={styles.batchList}>
            {finished.map((batch) => (
              <li key={batch.id}>
                <BatchRow batch={batch} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </Page>
  );
}

function BatchRow({ batch }) {
  const s = batch.summary;
  const done = s.sent + s.archived >= s.total;
  return (
    <Link to={`/otomasyon/${batch.id}`} className={styles.batchRow}>
      <span className={styles.batchThumbs} aria-hidden="true">
        {batch.thumbs.slice(0, 4).map((url) => (
          <img key={url} src={url} alt="" loading="lazy" />
        ))}
      </span>
      <span className={styles.batchInfo}>
        <strong>{batchTitle(batch)}</strong>
        <span className="k-faint">
          {s.total} ürün · {timeAgo(batch.createdAt)}
        </span>
      </span>
      <span className={styles.batchChips}>
        {s.setup > 0 && <Chip tone="warn">{s.setup} seçim bekliyor</Chip>}
        {s.waiting > 0 && <Chip tone="info">{s.waiting} başlatılacak</Chip>}
        {s.running > 0 && <Chip tone="accent">{s.running} üretimde</Chip>}
        {s.failed > 0 && <Chip tone="fail">{s.failed} hata</Chip>}
        {s.sent > 0 && <Chip tone="ok">{s.sent} Drive'da</Chip>}
      </span>
      <span className={styles.batchProgress}>
        <Progress value={s.progress} tone={done ? "ok" : undefined} label="Parti ilerlemesi" />
        <span className="k-faint">%{Math.round(s.progress * 100)}</span>
      </span>
    </Link>
  );
}

// ── One batch: wizard → board ───────────────────────────────────────────────

function BatchView({ batchId }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const { data, error, isLoading } = useBatch(batchId);
  // null = decide from the data; "wizard" | "board" once the operator chose.
  const [view, setView] = useState(params.get("pano") === "1" ? "board" : null);
  const [startAt, setStartAt] = useState(null);
  const invalidate = [flowKeys.batch(batchId), flowKeys.batches, flowKeys.overview];
  const start = useAction(() => batchApi.start(batchId), {
    invalidate,
    success: (result) => (result.started.length ? `${result.started.length} ürün için otomasyon başladı.` : "Başlatılacak ürün yok."),
    onDone: (result) => queryClient.setQueryData(flowKeys.batch(batchId), { batch: result.batch, products: result.products })
  });
  const pause = useAction(() => batchApi.pause(batchId), { invalidate, success: "Otomasyon duraklatıldı. Çalışan iş bitince yenisi başlamaz." });

  if (isLoading) return <p className="k-muted">Yükleniyor…</p>;
  if (error || !data) {
    return (
      <Empty icon={FolderOpen} title="Parti bulunamadı" action={<Button as={Link} to="/otomasyon">Otomasyona dön</Button>}>
        {error?.message}
      </Empty>
    );
  }

  const { batch, products } = data;
  const s = batch.summary;
  const live = products.filter((p) => p.state !== "archived");
  const mode = view || (s.setup > 0 ? "wizard" : "board");
  const allSent = s.total > 0 && s.sent + s.archived >= s.total;
  const autopilotOn = live.some((p) => p.autopilot);
  const step = mode === "wizard" ? 2 : 3;

  const openWizard = (code = null) => {
    setStartAt(code);
    setView("wizard");
  };

  return (
    <Page>
      <header className={styles.batchHead}>
        <Link to="/otomasyon" className="k-iconbtn" aria-label="Otomasyona dön" title="Otomasyona dön">
          <ArrowLeft size={16} aria-hidden="true" />
        </Link>
        <div>
          <h1>{batchTitle(batch)}</h1>
          <p className="k-faint">{s.total} ürün</p>
        </div>
        <ol className={styles.steps} aria-label="Adımlar">
          <li data-state="done">
            <span><Images size={14} aria-hidden="true" /></span> Görseller
          </li>
          <li data-state={step === 2 ? "current" : s.setup === 0 ? "done" : "todo"}>
            <button type="button" onClick={() => openWizard()} disabled={!live.length}>
              <span><LayoutGrid size={14} aria-hidden="true" /></span> Mockup seçimi
            </button>
          </li>
          <li data-state={step === 3 ? "current" : allSent ? "done" : "todo"}>
            <button type="button" onClick={() => setView("board")}>
              <span><CloudUpload size={14} aria-hidden="true" /></span> Üretim
            </button>
          </li>
        </ol>
      </header>

      {mode === "wizard" && live.length > 0 ? (
        <MockupWizard
          products={live}
          startAt={startAt}
          onExit={() => setView("board")}
          onFinish={async () => {
            // A failed start already shows its own toast; the board has the button to retry.
            await start.mutateAsync().catch(() => {});
            setView("board");
          }}
        />
      ) : (
        <>
          {allSent ? (
            <Callout tone="ok" icon={CircleCheck}>
              <strong>Hepsi Drive'da.</strong> Windows panelinde “Drive'dan yenile” deyince ürünler görünür; otomatik yayın açıksa kendiliğinden Etsy'ye gider.
            </Callout>
          ) : (
            <div className={styles.runBar}>
              <div className={styles.runInfo}>
                <strong>%{Math.round(s.progress * 100)}</strong>
                <Progress value={s.progress} label="Parti ilerlemesi" />
                <span className="k-row">
                  {s.setup > 0 && <Chip tone="warn">{s.setup} seçim bekliyor</Chip>}
                  {s.waiting > 0 && <Chip tone="info">{s.waiting} başlatılacak</Chip>}
                  {s.running > 0 && <Chip tone="accent">{s.running} üretimde</Chip>}
                  {s.failed > 0 && <Chip tone="fail">{s.failed} hata</Chip>}
                  {s.sent > 0 && <Chip tone="ok">{s.sent} Drive'da</Chip>}
                </span>
              </div>
              <div className="k-row">
                {s.setup > 0 && (
                  <Button icon={LayoutGrid} onClick={() => openWizard()}>
                    Seçime devam et
                  </Button>
                )}
                {autopilotOn && s.running > 0 && (
                  <Button icon={Pause} onClick={() => pause.mutate()} disabled={pause.isPending}>
                    Duraklat
                  </Button>
                )}
                {s.waiting > 0 && (
                  <Button variant="primary" size="lg" icon={Play} onClick={() => start.mutate()} disabled={start.isPending}>
                    {batch.startedAt ? "Devam ettir" : "Otomasyonu başlat"}
                  </Button>
                )}
              </div>
            </div>
          )}
          {s.failed > 0 && (
            <Callout tone="fail" icon={TriangleAlert}>
              <strong>{s.failed} üründe hata var.</strong> Otomasyon o ürünü durdurur, diğerleri devam eder. Kartındaki “Tekrar dene” ile kaldığı aşamadan sürdürebilirsin.
            </Callout>
          )}
          <BatchBoard products={products} onPick={openWizard} />
          {!products.length && <Empty icon={FolderOpen} title="Bu partide ürün kalmadı" action={<Button onClick={() => navigate("/otomasyon")}>Otomasyona dön</Button>} />}
        </>
      )}
    </Page>
  );
}

import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Check, ChevronLeft, ChevronRight, CircleAlert, ImageOff, KeyRound, LoaderCircle, RefreshCw, Rocket, Settings2, ShoppingBag, Sparkles, Star, Trash2, X } from "lucide-react";
import { flowKeys, remixApi, useAction, useRemixSettings, useRemixSources, useRemixes } from "../../lib/flow.js";
import { timeAgo } from "../../lib/format.js";
import { ORIENTATION_LABELS, SET_LABELS } from "../../lib/studio.js";
import { Button } from "../../components/ui/Button.jsx";
import { Modal } from "../../components/ui/controls.jsx";
import { Artwork, Callout, Card, Chip, Choices, Empty, IconButton, Page, PageHead, SearchInput, Tabs } from "../../components/kit.jsx";
import styles from "./RemixPage.module.css";

const PAGE_SIZE = 60;
const STATUS = {
  queued: { label: "Sırada", tone: "info" },
  generating: { label: "Üretiliyor", tone: "accent" },
  ready: { label: "İncelemeye hazır", tone: "ok" },
  failed: { label: "Hata", tone: "fail" },
  approved: { label: "Onaylandı", tone: "ok" }
};
const INVALIDATE = [["remixes"], ["remix-sources"], flowKeys.overview];

export function RemixPage() {
  const [params, setParams] = useSearchParams();
  const tab = ["kaynak", "inceleme", "onaylanan", "ayarlar"].includes(params.get("sekme")) ? params.get("sekme") : "kaynak";
  const setTab = (value) => setParams(value === "kaynak" ? {} : { sekme: value });
  const { data: settings } = useRemixSettings();
  const { data: open } = useRemixes("open");
  const counts = open?.counts || {};
  const reviewCount = (counts.queued || 0) + (counts.generating || 0) + (counts.ready || 0) + (counts.failed || 0);

  return (
    <Page>
      <PageHead
        title="Remix"
        sub="Ana mağazanın arşivindeki ürünleri kaynak al, ChatGPT görsel modeliyle yeni ve farklı bir versiyonunu üret. Beğendiklerini onayla; bu mağazanın ürünü olarak otomasyona girerler."
      />

      {settings && !settings.configured && (
        <Callout tone="warn" icon={KeyRound}>
          <strong>OpenAI anahtarı tanımlı değil.</strong> Proje klasöründeki <code>.env</code> dosyasına <code>OPENAI_API_KEY=…</code> yazıp paneli yeniden başlat; o zamana kadar remix üretilemez.
        </Callout>
      )}

      <div className="k-toolbar">
        <Tabs
          label="Remix bölümleri"
          value={tab}
          onChange={setTab}
          options={[
            { value: "kaynak", label: "Kaynaklar", icon: ShoppingBag },
            { value: "inceleme", label: "İncelenecekler", icon: Sparkles, count: reviewCount },
            { value: "onaylanan", label: "Onaylananlar", icon: Check, count: counts.approved },
            { value: "ayarlar", label: "Ayarlar", icon: Settings2 }
          ]}
        />
      </div>

      {tab === "kaynak" && <Sources settings={settings} onCreated={() => setTab("inceleme")} />}
      {tab === "inceleme" && <Review remixes={open?.remixes} settings={settings} onPickSources={() => setTab("kaynak")} />}
      {tab === "onaylanan" && <Approved />}
      {tab === "ayarlar" && <RemixSettings settings={settings} />}
    </Page>
  );
}

// ── Sources: the main shop's archive ────────────────────────────────────────

function Sources({ settings, onCreated }) {
  const [query, setQuery] = useState("");
  const [bestSeller, setBestSeller] = useState(false);
  const [setSize, setSetSize] = useState("");
  const [orientation, setOrientation] = useState("");
  const [state, setState] = useState("new");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(() => new Map());
  const [dialogOpen, setDialogOpen] = useState(false);
  const filters = { q: query.trim(), bestSeller, setSize, orientation, state, page, pageSize: PAGE_SIZE };
  const { data, isLoading, error, isPlaceholderData } = useRemixSources(filters);
  const sources = data?.sources || [];
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;

  useEffect(() => setPage(1), [query, bestSeller, setSize, orientation, state]);

  const toggle = (source, on) =>
    setSelected((prev) => {
      const next = new Map(prev);
      on ? next.set(source.id, source) : next.delete(source.id);
      return next;
    });
  const pageAllSelected = sources.length > 0 && sources.every((s) => selected.has(s.id));
  const togglePage = () =>
    setSelected((prev) => {
      const next = new Map(prev);
      for (const s of sources) pageAllSelected ? next.delete(s.id) : next.set(s.id, s);
      return next;
    });
  const picked = [...selected.values()];
  const imageCount = picked.reduce((sum, s) => sum + s.setSize, 0);

  return (
    <>
      <div className="k-toolbar">
        <SearchInput value={query} onChange={setQuery} placeholder="Kaynak no, başlık ya da Etsy listing no…" label="Kaynak ara" />
        <button type="button" className={styles.toggle} aria-pressed={bestSeller} onClick={() => setBestSeller((v) => !v)}>
          <Star size={14} aria-hidden="true" fill={bestSeller ? "currentColor" : "none"} />
          Best seller{data?.facets ? ` · ${data.facets.bestSellers}` : ""}
        </button>
        <select className="k-select" value={state} onChange={(e) => setState(e.target.value)} aria-label="Remix durumu">
          <option value="new">Remix yapılmamış</option>
          <option value="remixed">Remix yapılmış</option>
          <option value="all">Hepsi</option>
        </select>
        <select className="k-select" value={setSize} onChange={(e) => setSetSize(e.target.value)} aria-label="Ürün tipi">
          <option value="">Tüm tipler</option>
          <option value="1">Tekli</option>
          <option value="2">2'li set</option>
          <option value="3">3'lü set</option>
        </select>
        <select className="k-select" value={orientation} onChange={(e) => setOrientation(e.target.value)} aria-label="Yön">
          <option value="">Tüm yönler</option>
          <option value="vertical">Dikey</option>
          <option value="horizontal">Yatay</option>
          <option value="square">Kare</option>
        </select>
        <span className="k-spacer" />
        {data && <span className="k-faint">{data.total} ürün</span>}
        {sources.length > 0 && (
          <Button variant="ghost" onClick={togglePage}>
            {pageAllSelected ? "Sayfayı bırak" : "Sayfayı seç"}
          </Button>
        )}
      </div>

      {error ? (
        <Empty icon={CircleAlert} title="Arşiv okunamadı">{error.message}</Empty>
      ) : isLoading ? (
        <p className="k-muted">Arşiv okunuyor…</p>
      ) : sources.length === 0 ? (
        <Empty icon={ImageOff} title="Eşleşen kaynak yok">
          {state === "new" ? "Bu filtrelerle remix yapılmamış ürün kalmadı. Filtreyi “Hepsi” yapıp tekrar bak." : "Filtreleri gevşetmeyi dene."}
        </Empty>
      ) : (
        <ul className={styles.sources} data-loading={isPlaceholderData ? "true" : "false"}>
          {sources.map((source) => {
            const on = selected.has(source.id);
            return (
              <li key={source.id}>
                <button type="button" className="k-tile" data-selected={on ? "true" : "false"} onClick={() => toggle(source, !on)} aria-pressed={on}>
                  <div className="k-tile-media">
                    <Artwork pieces={source.pieces.map((p) => p.thumbUrl)} orientation={source.orientation} />
                    <span className="k-check" data-checked={on ? "true" : "false"} aria-hidden="true">
                      <Check size={14} strokeWidth={3} />
                    </span>
                    <div className="k-tile-badges">
                      {source.bestSeller && (
                        <Chip tone="overlay" icon={Star}>
                          Best seller
                        </Chip>
                      )}
                    </div>
                    <div className="k-tile-foot">
                      {source.remixes.length > 0 && (
                        <Chip tone="overlay" icon={Sparkles}>
                          {source.remixes.length} remix
                        </Chip>
                      )}
                    </div>
                  </div>
                  <div className="k-tile-meta">
                    <span className="k-tile-title">{source.title || `Kaynak #${source.id}`}</span>
                    <span className="k-faint">
                      #{source.id} · {SET_LABELS[source.setSize]} · {ORIENTATION_LABELS[source.orientation]}
                      {source.listed ? " · Etsy'de" : ""}
                    </span>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {pages > 1 && (
        <div className={styles.pager}>
          <IconButton icon={ChevronLeft} label="Önceki sayfa" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1} />
          <span className="k-faint">
            Sayfa {page} / {pages}
          </span>
          <IconButton icon={ChevronRight} label="Sonraki sayfa" onClick={() => setPage((p) => Math.min(pages, p + 1))} disabled={page >= pages} />
        </div>
      )}

      {picked.length > 0 && (
        <div className="k-actionbar" role="region" aria-label="Seçilen kaynaklar">
          <span className="k-actionbar-count">
            {picked.length} ürün · {imageCount} görsel
          </span>
          <Button variant="primary" icon={Sparkles} onClick={() => setDialogOpen(true)} disabled={!settings?.configured} title={settings?.configured ? undefined : "OPENAI_API_KEY tanımlı değil"}>
            Yeni versiyon üret
          </Button>
          <IconButton icon={X} label="Seçimi temizle" onClick={() => setSelected(new Map())} />
        </div>
      )}

      <GenerateDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        sources={picked}
        settings={settings}
        onCreated={() => {
          setSelected(new Map());
          setDialogOpen(false);
          onCreated();
        }}
      />
    </>
  );
}

function GenerateDialog({ open, onClose, sources, settings, onCreated }) {
  const [variation, setVariation] = useState("balanced");
  const [note, setNote] = useState("");
  useEffect(() => {
    if (open) {
      setVariation(settings?.variation || "balanced");
      setNote("");
    }
  }, [open, settings]);
  const create = useAction(() => remixApi.create(sources.map((s) => s.id), { variation, note }), {
    invalidate: INVALIDATE,
    success: ({ remixes }) => `${remixes.length} remix sıraya alındı.`,
    onDone: onCreated
  });
  const images = sources.reduce((sum, s) => sum + s.setSize, 0);
  const model = settings?.models?.find((m) => m.id === settings.model)?.label || settings?.model;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Yeni versiyon üret"
      footer={
        <>
          <span className="k-faint">
            {sources.length} ürün · {images} görsel · {model} · {settings?.quality}
          </span>
          <Button variant="primary" icon={Sparkles} onClick={() => create.mutate()} disabled={create.isPending || !sources.length}>
            {create.isPending ? "Sıraya alınıyor…" : `${images} görsel üret`}
          </Button>
        </>
      }
    >
      <div className="k-stack">
        <div className="k-field">
          <span className="k-label">Orijinalden ne kadar uzaklaşsın?</span>
          <Choices label="Farklılık seviyesi" value={variation} onChange={setVariation} options={(settings?.variations || []).map((v) => ({ value: v.id, label: v.label, hint: v.hint }))} />
        </div>
        <label className="k-field">
          <span className="k-label">Ek yönlendirme (isteğe bağlı, İngilizce yazmak daha iyi sonuç verir)</span>
          <textarea className="k-input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="ör. warmer earthy palette, more negative space" maxLength={600} />
        </label>
        <p className="k-faint">
          Her görsel OpenAI'da 30–90 saniye sürer; iki tanesi aynı anda üretilir. Setlerde parçalar sırayla üretilir ki birbirine uysun. Sonuçlar “İncelenecekler” sekmesine düşer; onaylamadan hiçbiri ürüne dönüşmez.
        </p>
      </div>
    </Modal>
  );
}

// ── Review: generated versions next to their originals ──────────────────────

function Review({ remixes, settings, onPickSources }) {
  const navigate = useNavigate();
  const [excluded, setExcluded] = useState(() => new Set());
  const [redo, setRedo] = useState(null);
  const [zoom, setZoom] = useState(null);
  const list = remixes || [];
  const ready = list.filter((r) => r.status === "ready");
  const chosen = ready.filter((r) => !excluded.has(r.id));
  const busy = list.filter((r) => r.status === "queued" || r.status === "generating").length;

  const approve = useAction(() => remixApi.approve(chosen.map((r) => r.id)), {
    invalidate: [...INVALIDATE, ["products"], flowKeys.batches],
    success: ({ codes }) => `${codes.length} ürün oluşturuldu. Şimdi mockup'ları seç.`,
    onDone: ({ batchId }) => navigate(`/otomasyon/${batchId}`)
  });
  const remove = useAction((id) => remixApi.remove(id), { invalidate: INVALIDATE });

  if (!remixes) return <p className="k-muted">Yükleniyor…</p>;
  if (!list.length) {
    return (
      <Empty icon={Sparkles} title="İncelenecek remix yok" action={<Button variant="primary" icon={ShoppingBag} onClick={onPickSources}>Kaynak seç</Button>}>
        Kaynaklar sekmesinden arşivdeki ürünleri seçip “Yeni versiyon üret” de; sonuçlar burada orijinalleriyle yan yana görünür.
      </Empty>
    );
  }

  return (
    <>
      <div className={styles.reviewBar}>
        <div>
          <strong>{ready.length} remix incelemeye hazır</strong>
          <p className="k-faint">
            {busy > 0 ? `${busy} tanesi üretiliyor ya da sırada · ` : ""}
            Beğenmediklerinin işaretini kaldır ya da yeniden ürettir; onayladıkların ürüne dönüşüp tek bir otomasyon partisine girer.
          </p>
        </div>
        <Button variant="primary" size="lg" icon={Rocket} onClick={() => approve.mutate()} disabled={!chosen.length || approve.isPending}>
          {approve.isPending ? "Ürünler oluşturuluyor…" : `${chosen.length} remix'i onayla ve otomasyona al`}
        </Button>
      </div>

      <ul className={styles.review}>
        {list.map((remix) => {
          const meta = STATUS[remix.status];
          const on = remix.status === "ready" && !excluded.has(remix.id);
          return (
            <li key={remix.id}>
              <article className={styles.remix} data-selected={on ? "true" : "false"} data-status={remix.status}>
                <header className={styles.remixHead}>
                  {remix.status === "ready" && (
                    <label className={styles.approveBox}>
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={(e) =>
                          setExcluded((prev) => {
                            const next = new Set(prev);
                            e.target.checked ? next.delete(remix.id) : next.add(remix.id);
                            return next;
                          })
                        }
                      />
                      Onayla
                    </label>
                  )}
                  <div className={styles.remixTitle}>
                    <strong>{remix.sourceTitle || `Kaynak #${remix.sourceId}`}</strong>
                    <span className="k-faint">
                      #{remix.sourceId} · {SET_LABELS[remix.setSize]} · {ORIENTATION_LABELS[remix.orientation]}
                      {remix.costUsd ? ` · $${remix.costUsd.toFixed(2)}` : ""} · {timeAgo(remix.updatedAt)}
                    </span>
                  </div>
                  <span className="k-spacer" />
                  {remix.sourceBestSeller && (
                    <Chip tone="star" icon={Star}>
                      Best seller
                    </Chip>
                  )}
                  <Chip tone={meta.tone} icon={remix.status === "generating" ? LoaderCircle : undefined}>
                    {meta.label}
                  </Chip>
                  {(remix.status === "ready" || remix.status === "failed") && (
                    <Button size="sm" icon={RefreshCw} onClick={() => setRedo({ remix, position: null })}>
                      Yeniden üret
                    </Button>
                  )}
                  <IconButton
                    icon={Trash2}
                    label="Remix'i sil"
                    disabled={remix.status === "generating" || remove.isPending}
                    onClick={() => window.confirm("Bu remix silinsin mi? Kaynak ürün yeniden “remix yapılmamış” görünür.") && remove.mutate(remix.id)}
                  />
                </header>

                {remix.error && <p className={styles.remixError}>{remix.error}</p>}

                <div className={styles.compare} data-pieces={remix.setSize}>
                  <div className={styles.side}>
                    <span className={styles.sideLabel}>Orijinal</span>
                    <div className={styles.sidePieces}>
                      {remix.pieces.map((piece) => (
                        <img key={piece.position} src={piece.sourceThumbUrl} alt={`Orijinal parça ${piece.position}`} loading="lazy" />
                      ))}
                    </div>
                  </div>
                  <div className={styles.side} data-new="true">
                    <span className={styles.sideLabel}>Yeni versiyon</span>
                    <div className={styles.sidePieces}>
                      {remix.pieces.map((piece) =>
                        piece.thumbUrl ? (
                          <div key={piece.position} className={styles.newPiece}>
                            <button type="button" onClick={() => setZoom({ remix, piece })} aria-label={`Yeni versiyon, parça ${piece.position} — büyüt`}>
                              <img src={piece.thumbUrl} alt="" loading="lazy" />
                            </button>
                            {remix.setSize > 1 && remix.status === "ready" && (
                              <button type="button" className={styles.redoPiece} onClick={() => setRedo({ remix, position: piece.position })} title="Sadece bu parçayı yeniden üret" aria-label={`Parça ${piece.position}'i yeniden üret`}>
                                <RefreshCw size={12} aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        ) : (
                          <div key={piece.position} className={styles.pending} data-status={piece.status}>
                            {piece.status === "failed" ? <CircleAlert size={20} aria-hidden="true" /> : <LoaderCircle size={20} aria-hidden="true" className={piece.status === "generating" ? "k-spin" : undefined} />}
                            <span>{piece.status === "failed" ? "Üretilemedi" : piece.status === "generating" ? "Üretiliyor…" : "Sırada"}</span>
                          </div>
                        )
                      )}
                    </div>
                  </div>
                </div>
              </article>
            </li>
          );
        })}
      </ul>

      <RegenerateDialog target={redo} onClose={() => setRedo(null)} settings={settings} />
      <Modal open={Boolean(zoom)} onClose={() => setZoom(null)} wide title={zoom ? `Kaynak #${zoom.remix.sourceId} · parça ${zoom.piece.position}` : ""}>
        {zoom && (
          <div className={styles.zoom}>
            <figure>
              <img src={zoom.piece.sourceThumbUrl} alt="Orijinal" />
              <figcaption>Orijinal</figcaption>
            </figure>
            <figure>
              <img src={zoom.piece.url} alt="Yeni versiyon" />
              <figcaption>
                Yeni · {zoom.piece.width}×{zoom.piece.height} px
              </figcaption>
            </figure>
          </div>
        )}
      </Modal>
    </>
  );
}

function RegenerateDialog({ target, onClose, settings }) {
  const [variation, setVariation] = useState("balanced");
  const [note, setNote] = useState("");
  useEffect(() => {
    if (target) {
      setVariation(target.remix.options?.variation || settings?.variation || "balanced");
      setNote(target.remix.options?.note || "");
    }
  }, [target, settings]);
  const run = useAction(() => remixApi.regenerate(target.remix.id, { position: target.position, variation, note }), {
    invalidate: INVALIDATE,
    success: "Yeniden üretim sıraya alındı.",
    onDone: onClose
  });
  // Later pieces are matched to piece 1, so redoing it redoes the whole set.
  const whole = target && (target.position == null || target.position === 1);
  return (
    <Modal
      open={Boolean(target)}
      onClose={onClose}
      title={target ? (whole ? "Yeniden üret" : `Parça ${target.position}'i yeniden üret`) : ""}
      footer={
        <Button variant="primary" icon={RefreshCw} onClick={() => run.mutate()} disabled={run.isPending}>
          {run.isPending ? "Sıraya alınıyor…" : "Yeniden üret"}
        </Button>
      }
    >
      {target && (
        <div className="k-stack">
          <div className="k-field">
            <span className="k-label">Farklılık seviyesi</span>
            <Choices label="Farklılık seviyesi" value={variation} onChange={setVariation} options={(settings?.variations || []).map((v) => ({ value: v.id, label: v.label, hint: v.hint }))} />
          </div>
          <label className="k-field">
            <span className="k-label">Ne değişsin? (isteğe bağlı)</span>
            <textarea className="k-input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="ör. less busy background, keep the animal but change the pose" maxLength={600} />
          </label>
          {target.remix.setSize > 1 && whole && <p className="k-faint">Setin diğer parçaları ilk parçaya uydurulduğu için setin tamamı yeniden üretilir.</p>}
        </div>
      )}
    </Modal>
  );
}

// ── Approved ────────────────────────────────────────────────────────────────

function Approved() {
  const { data, isLoading } = useRemixes("approved");
  const list = data?.remixes || [];
  if (isLoading) return <p className="k-muted">Yükleniyor…</p>;
  if (!list.length) return <Empty icon={Check} title="Henüz onaylanmış remix yok">Onayladığın remix'ler bu mağazanın ürünü olur ve burada kaynağıyla birlikte listelenir.</Empty>;
  return (
    <ul className={styles.approved}>
      {list.map((remix) => (
        <li key={remix.id}>
          <Link to={`/urunler/${remix.productCode}`} className="k-tile">
            <div className={styles.approvedPair}>
              <Artwork pieces={remix.pieces.map((p) => p.sourceThumbUrl)} orientation={remix.orientation} alt="Orijinal" />
              <Artwork pieces={remix.pieces.map((p) => p.thumbUrl).filter(Boolean)} orientation={remix.orientation} alt="Yeni versiyon" />
            </div>
            <div className="k-tile-meta">
              <span className="k-tile-title">
                <span className="k-mono">{remix.productCode}</span> ← #{remix.sourceId}
              </span>
              <span className="k-faint">{timeAgo(remix.updatedAt)}</span>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}

// ── Settings ────────────────────────────────────────────────────────────────

function RemixSettings({ settings }) {
  const [form, setForm] = useState(null);
  useEffect(() => {
    if (settings) setForm({ model: settings.model, quality: settings.quality, size: settings.size, variation: settings.variation, prompt: settings.prompt });
  }, [settings]);
  const save = useAction((body) => remixApi.saveSettings(body), { invalidate: [flowKeys.remixSettings], success: "Remix ayarları kaydedildi." });
  const dirty = useMemo(() => form && settings && ["model", "quality", "size", "variation", "prompt"].some((k) => form[k] !== settings[k]), [form, settings]);
  if (!form) return <p className="k-muted">Yükleniyor…</p>;
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const knownModel = settings.models.some((m) => m.id === form.model);

  return (
    <div className={styles.settings}>
      <Card title="Görsel modeli">
        <div className={styles.settingsGrid}>
          <label className="k-field">
            <span className="k-label">Model</span>
            <select className="k-input" value={knownModel ? form.model : "__custom"} onChange={(e) => setForm((f) => ({ ...f, model: e.target.value === "__custom" ? "" : e.target.value }))}>
              {settings.models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
              <option value="__custom">Başka bir model…</option>
            </select>
            {!knownModel && <input className="k-input" value={form.model} onChange={set("model")} placeholder="model kimliği" aria-label="Model kimliği" />}
          </label>
          <label className="k-field">
            <span className="k-label">Kalite</span>
            <select className="k-input" value={form.quality} onChange={set("quality")}>
              {settings.qualities.map((q) => (
                <option key={q} value={q}>
                  {q}
                </option>
              ))}
            </select>
          </label>
          <label className="k-field">
            <span className="k-label">Çıktı boyutu</span>
            <select className="k-input" value={form.size} onChange={set("size")}>
              {settings.sizes.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <label className="k-field">
            <span className="k-label">Varsayılan farklılık</span>
            <select className="k-input" value={form.variation} onChange={set("variation")}>
              {settings.variations.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label} — {v.hint}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="k-faint" style={{ marginTop: "var(--space-3)" }}>
          Çıktının kısa kenarı kaynağın en-boy oranını izler. Baskı boyutuna büyütmeyi otomasyondaki upscale aşaması yapar; büyük çıktı ve yüksek kalite daha pahalıdır.
        </p>
      </Card>

      <Card
        title="Prompt"
        actions={
          settings.customPrompt && (
            <Button size="sm" variant="ghost" onClick={() => save.mutate({ resetPrompt: true })} disabled={save.isPending}>
              Varsayılana dön
            </Button>
          )
        }
      >
        <div className="k-stack">
          <textarea className={`k-input ${styles.prompt}`} rows={18} value={form.prompt} onChange={set("prompt")} spellCheck={false} aria-label="Remix promptu" />
          <p className="k-faint">
            Yer tutucular: <code>{"{variation}"}</code> farklılık seviyesi (zorunlu), <code>{"{orientation}"}</code> yön, <code>{"{set}"}</code> set parçası açıklaması, <code>{"{note}"}</code> üretirken yazdığın ek yönlendirme.
          </p>
        </div>
      </Card>

      <div className="k-row">
        <span className="k-faint">
          Bugüne kadar {settings.usage.images} görsel üretildi{settings.usage.costUsd ? ` · yaklaşık $${settings.usage.costUsd.toFixed(2)}` : ""}.
        </span>
        <span className="k-spacer" />
        <Button variant="primary" onClick={() => save.mutate(form)} disabled={!dirty || save.isPending}>
          {save.isPending ? "Kaydediliyor…" : "Kaydet"}
        </Button>
      </div>
    </div>
  );
}

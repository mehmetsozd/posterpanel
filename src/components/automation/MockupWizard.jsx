import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, CopyCheck, Dices, Film, Rocket, Star, Trash2, Undo2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { ORIENTATION_LABELS, SET_LABELS, applyProduct, useLibrary, useVideoStyles } from "../../lib/studio.js";
import { batchApi } from "../../lib/flow.js";
import { MOD_KEY } from "../../lib/format.js";
import { useToast } from "../../lib/toast.jsx";
import { Button } from "../ui/Button.jsx";
import { Switch } from "../ui/controls.jsx";
import { Artwork, Chip, SearchInput } from "../kit.jsx";
import styles from "./automation.module.css";

const MAX = 20;
const RANDOM_COUNT = 8;
const shapeOf = (p) => `${p.orientation}:${p.setSize}`;
const shuffle = (list) => list.map((v) => [Math.random(), v]).sort((a, b) => a[0] - b[0]).map(([, v]) => v);

// Step 2 of an automation: walk the batch one product at a time and pick the
// listing mockups (click order = listing order) and, for sets and square
// prints, the video template. Nothing renders yet — Photoshop would steal the
// screen — everything starts together when the last product is saved.
export function MockupWizard({ products, startAt, onFinish, onExit }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [index, setIndex] = useState(() => Math.max(0, startAt != null ? products.findIndex((p) => p.code === startAt) : products.findIndex((p) => p.state === "setup")));
  const product = products[Math.min(index, products.length - 1)];
  const [picked, setPicked] = useState([]);
  const [videoStyle, setVideoStyle] = useState("");
  const [skipVideo, setSkipVideo] = useState(false);
  const [query, setQuery] = useState("");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [saving, setSaving] = useState(false);
  // Last saved choice per product shape, for "same as previous".
  const lastChoice = useRef(new Map());
  const gridRef = useRef(null);

  const { data, isLoading } = useLibrary({ orientation: product.orientation, setSize: product.setSize, onlyEnabled: "1" });
  const { data: videoStyles = [] } = useVideoStyles(product);
  const library = data?.mockups || [];

  // Seed from what the product already has whenever we land on another one.
  useEffect(() => {
    setPicked(product.mockups.filter((m) => m.mockupId != null).map((m) => m.mockupId));
    setVideoStyle(product.videoStyle || "");
    setSkipVideo(product.skipVideo);
    setQuery("");
    gridRef.current?.scrollTo({ top: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product.code]);

  // Sets and squares need a template; default to the first so "next" is one click.
  useEffect(() => {
    if (product.videoStyleRequired && !videoStyle && videoStyles.length) setVideoStyle(videoStyles[0].id);
  }, [product.videoStyleRequired, videoStyle, videoStyles]);

  const visible = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("tr");
    return library.filter((m) => (!favoritesOnly || m.favorite) && (!q || m.name.toLocaleLowerCase("tr").includes(q)));
  }, [library, query, favoritesOnly]);
  const byId = useMemo(() => new Map(library.map((m) => [m.id, m])), [library]);

  const toggle = (id) => setPicked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= MAX ? prev : [...prev, id]));
  const random = () => {
    const pool = [...shuffle(library.filter((m) => m.favorite)), ...shuffle(library.filter((m) => !m.favorite))];
    setPicked(pool.slice(0, RANDOM_COUNT).map((m) => m.id));
  };
  const previous = lastChoice.current.get(shapeOf(product));
  const applyPrevious = () => {
    setPicked(previous.mockupIds.filter((id) => byId.has(id)));
    if (previous.videoStyle) setVideoStyle(previous.videoStyle);
  };

  const needsStyle = product.videoStyleRequired && !skipVideo;
  const problem = !picked.length ? "En az bir mockup seç." : needsStyle && !videoStyle ? "Video stili seç." : null;
  const isLast = index === products.length - 1;
  const remainingSameShape = products.filter((p, i) => i > index && shapeOf(p) === shapeOf(product) && p.state !== "sent");

  const body = () => ({ mockupIds: picked, skipVideo, ...(product.videoStyleRequired ? { videoStyle: videoStyle || null } : {}) });

  const saveOne = async (target, payload) => {
    const { product: updated } = await batchApi.setup(target.code, payload);
    applyProduct(queryClient, updated);
    return updated;
  };

  const next = async () => {
    if (problem || saving) return;
    setSaving(true);
    try {
      const payload = body();
      await saveOne(product, payload);
      lastChoice.current.set(shapeOf(product), payload);
      if (isLast) await onFinish();
      else setIndex((i) => i + 1);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSaving(false);
    }
  };

  // Same choice for every later product of the same shape, then move on to the
  // first product that still needs a decision (or finish).
  const applyToRest = async () => {
    if (problem || saving) return;
    setSaving(true);
    try {
      const payload = body();
      const targets = [product, ...remainingSameShape];
      for (const target of targets) await saveOne(target, payload);
      lastChoice.current.set(shapeOf(product), payload);
      const done = new Set(targets.map((t) => t.code));
      const pendingIndex = products.findIndex((p, i) => i > index && !done.has(p.code));
      toast.show(`${targets.length} ürüne aynı seçim uygulandı.`);
      if (pendingIndex === -1) await onFinish();
      else setIndex(pendingIndex);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSaving(false);
    }
  };

  // ⌘/Ctrl+Enter = save & next.
  const nextRef = useRef(next);
  nextRef.current = next;
  useEffect(() => {
    const onKey = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        nextRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className={styles.wizard}>
      <aside className={styles.wizSide}>
        <div className={styles.wizCount}>
          <span>
            Ürün <strong>{index + 1}</strong> / {products.length}
          </span>
          <span className="k-mono">{product.code}</span>
        </div>
        <ol className={styles.wizDots} aria-label="Ürünler">
          {products.map((p, i) => (
            <li key={p.code}>
              <button
                type="button"
                data-state={i === index ? "current" : p.mockups.length && !p.needsVideoStyle ? "done" : "todo"}
                onClick={() => setIndex(i)}
                aria-label={`Ürün ${i + 1}${i === index ? " (şu an)" : ""}`}
                title={p.code}
                disabled={saving}
              />
            </li>
          ))}
        </ol>

        <div className={styles.wizArt}>
          <Artwork pieces={product.artworks.map((a) => a.thumbUrl)} orientation={product.orientation} alt={`${product.code} tasarımı`} />
        </div>
        <div className="k-row">
          <Chip>{SET_LABELS[product.setSize]}</Chip>
          <Chip>{ORIENTATION_LABELS[product.orientation]}</Chip>
          {product.origin?.type === "remix" && <Chip tone="accent">Remix · #{product.origin.sourceId}</Chip>}
        </div>

        <div className={styles.wizVideo}>
          <Switch label={<span className="k-row k-row--nowrap"><Film size={14} aria-hidden="true" /> Video üret</span>} checked={!skipVideo} onChange={(on) => setSkipVideo(!on)} />
          {needsStyle && (
            <label className="k-field">
              <span className="k-label">Video stili</span>
              <select className="k-input" value={videoStyle} onChange={(e) => setVideoStyle(e.target.value)}>
                {!videoStyles.length && <option value="">Stil bulunamadı</option>}
                {videoStyles.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.id}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        <div className={styles.wizPicked}>
          <div className="k-row">
            <span className="k-label">
              Seçilen {picked.length}/{MAX}
            </span>
            <span className="k-spacer" />
            {picked.length > 0 && (
              <button type="button" className={styles.textButton} onClick={() => setPicked([])}>
                <Trash2 size={12} aria-hidden="true" /> Temizle
              </button>
            )}
          </div>
          {picked.length === 0 ? (
            <p className="k-faint">Sağdan mockup'lara tıkla. Tıklama sırası listing'deki görsel sırası olur; ilki kapak görseli.</p>
          ) : (
            <ol className={styles.pickedStrip}>
              {picked.map((id, i) => (
                <li key={id}>
                  <button type="button" onClick={() => toggle(id)} title={`${byId.get(id)?.name || id} — kaldır`} aria-label={`${i + 1}. ${byId.get(id)?.name || id}, kaldır`}>
                    <img src={`/api/studio/library/${id}/thumb`} alt="" loading="lazy" />
                    <span>{i + 1}</span>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </div>
      </aside>

      <section className={styles.wizMain}>
        <div className={styles.wizToolbar}>
          <SearchInput value={query} onChange={setQuery} placeholder="Mockup ara…" label="Mockup ara" />
          <Switch label={<span className="k-row k-row--nowrap"><Star size={13} aria-hidden="true" /> Favoriler</span>} checked={favoritesOnly} onChange={setFavoritesOnly} />
          <span className="k-spacer" />
          {previous && (
            <Button size="sm" icon={Undo2} onClick={applyPrevious} title="Bir önceki üründe yaptığın seçimi buraya da uygula">
              Öncekiyle aynı
            </Button>
          )}
          <Button size="sm" icon={Dices} onClick={random} disabled={!library.length} title={`Favoriler önce, rastgele ${RANDOM_COUNT} mockup`}>
            Rastgele {RANDOM_COUNT}
          </Button>
          <span className="k-faint">{visible.length} mockup</span>
        </div>

        <div className={styles.wizGrid} ref={gridRef}>
          {isLoading ? (
            <p className="k-muted">Kütüphane yükleniyor…</p>
          ) : visible.length === 0 ? (
            <p className="k-muted">
              {library.length
                ? "Aramayla eşleşen mockup yok."
                : `${ORIENTATION_LABELS[product.orientation]} · ${SET_LABELS[product.setSize]} için etkin mockup yok. Mockup Kütüphanesi'nden etkinleştirebilirsin.`}
            </p>
          ) : (
            <ul>
              {visible.map((m) => {
                const order = picked.indexOf(m.id);
                return (
                  <li key={m.id}>
                    <button type="button" className={styles.mock} data-picked={order >= 0 ? "true" : "false"} onClick={() => toggle(m.id)} aria-pressed={order >= 0} aria-label={`${m.name}${order >= 0 ? `, sıra ${order + 1}` : ""}`}>
                      <img src={m.thumbUrl} alt="" loading="lazy" />
                      {order >= 0 && <span className={styles.mockOrder}>{order + 1}</span>}
                      {m.favorite && <Star size={12} className={styles.mockStar} aria-hidden="true" fill="currentColor" />}
                      <span className={styles.mockName}>{m.name}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <footer className={styles.wizFoot}>
          <Button variant="ghost" icon={ArrowLeft} onClick={() => (index === 0 ? onExit() : setIndex((i) => i - 1))} disabled={saving}>
            {index === 0 ? "Çık" : "Geri"}
          </Button>
          <span className="k-spacer" />
          {problem && <span className={styles.warn}>{problem}</span>}
          {remainingSameShape.length > 0 && (
            <Button icon={CopyCheck} onClick={applyToRest} disabled={Boolean(problem) || saving} title="Bu seçimi aynı tipteki kalan ürünlerin hepsine uygula">
              Kalan {remainingSameShape.length} ürüne de uygula
            </Button>
          )}
          <Button variant="primary" size="lg" icon={isLast ? Rocket : Check} onClick={next} disabled={Boolean(problem) || saving} title={`${MOD_KEY}Enter`}>
            {saving ? "Kaydediliyor…" : isLast ? "Kaydet ve otomasyonu başlat" : "Kaydet ve sonraki"}
            {!isLast && !saving && <ArrowRight size={16} aria-hidden="true" />}
          </Button>
        </footer>
      </section>
    </div>
  );
}

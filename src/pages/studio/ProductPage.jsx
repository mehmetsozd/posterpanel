import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Archive, ArchiveRestore, ArrowLeft, Sparkles, Star, Trash2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { ORIENTATION_LABELS, SET_LABELS, studioApi, useProduct, useProductMutation } from "../../lib/studio.js";
import { useToast } from "../../lib/toast.jsx";
import { Button } from "../../components/ui/Button.jsx";
import { Badge, Switch, inputClass } from "../../components/ui/controls.jsx";
import { StagePanel } from "../../components/studio/StagePanel.jsx";
import { MockupPanel } from "../../components/studio/MockupPanel.jsx";
import { ContentEditor } from "../../components/studio/ContentEditor.jsx";
import page from "../../components/ui/Page.module.css";
import styles from "./ProductPage.module.css";

export function ProductPage() {
  const { code } = useParams();
  const { data: product, error, isLoading } = useProduct(code);
  const contentRef = useRef(null);
  const mockupsRef = useRef(null);
  const [params, setParams] = useSearchParams();
  const [pickerOpen, setPickerOpen] = useState(false);

  // /urunler/<code>?mockup=sec opens the picker directly.
  useEffect(() => {
    if (product && params.get("mockup") === "sec") {
      setPickerOpen(true);
      setParams({}, { replace: true });
    }
  }, [product, params, setParams]);

  const openPicker = () => {
    mockupsRef.current?.scrollIntoView({ behavior: "smooth" });
    setPickerOpen(true);
  };

  if (isLoading) return <p className={styles.muted}>Yükleniyor…</p>;
  if (error || !product) {
    return (
      <div className={page.placeholder}>
        <p>{error?.message || "Ürün bulunamadı."}</p>
        <Link to="/urunler">Ürünlere dön</Link>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <ProductHeader product={product} />
      <div className={styles.columns}>
        <ArtworkViewer product={product} />
        <div className={styles.sections}>
          <section className={page.panel} aria-labelledby="h-stages">
            <h2 id="h-stages" className={styles.sectionTitle}>Aşamalar</h2>
            <StagePanel product={product} onEditContent={() => contentRef.current?.scrollIntoView({ behavior: "smooth" })} onPickMockups={openPicker} />
          </section>
          <section className={page.panel} aria-labelledby="h-mockups" ref={mockupsRef}>
            <h2 id="h-mockups" className={styles.sectionTitle}>Mockup'lar</h2>
            <MockupPanel product={product} pickerOpen={pickerOpen} setPickerOpen={setPickerOpen} />
          </section>
          <section className={page.panel} aria-labelledby="h-content" ref={contentRef}>
            <h2 id="h-content" className={styles.sectionTitle}>Listing içeriği</h2>
            <ContentEditor product={product} />
          </section>
        </div>
      </div>
    </div>
  );
}

function ProductHeader({ product }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [label, setLabel] = useState(product.label);
  const patch = useProductMutation((body) => studioApi.patch(product.code, body));
  const autopilot = useProductMutation((on) => studioApi.autopilot(product.code, on));
  const archive = useProductMutation(() => (product.archivedAt ? studioApi.unarchive(product.code) : studioApi.archive(product.code)));
  const star = useProductMutation(() => studioApi.bestSeller(product.code, !product.bestSeller));

  useEffect(() => setLabel(product.label), [product.label]);

  const remove = async () => {
    if (!window.confirm(`${product.code} ve tüm dosyaları kalıcı olarak silinsin mi?`)) return;
    try {
      await studioApi.remove(product.code);
      queryClient.invalidateQueries({ queryKey: ["products"] });
      toast.show(`${product.code} silindi.`);
      navigate("/urunler");
    } catch (e) {
      toast.error(e.message);
    }
  };

  return (
    <header className={styles.header}>
      <Link to="/urunler" className={styles.back} aria-label="Ürünlere dön">
        <ArrowLeft size={16} aria-hidden="true" />
      </Link>
      <span className={styles.code}>{product.code}</span>
      <Badge>{ORIENTATION_LABELS[product.orientation]}</Badge>
      <Badge>{SET_LABELS[product.setSize] || `${product.setSize}'li set`}</Badge>
      {product.origin?.type === "remix" && (
        <Badge tone="accent" title={product.origin.sourceTitle || undefined}>
          <Sparkles size={11} aria-hidden="true" /> Remix · kaynak #{product.origin.sourceId}
        </Badge>
      )}
      {product.publish && <Badge tone="ok">{product.publish.state === "active" ? "Etsy'de yayında" : "Etsy'de taslak"} · #{product.publish.listingId}</Badge>}
      {product.archivedAt && <Badge tone="warn">Arşivde</Badge>}
      <input
        className={`${inputClass} ${styles.label}`}
        value={label}
        placeholder="Kendi notun (sadece bu Mac'te kalır)"
        onChange={(e) => setLabel(e.target.value)}
        onBlur={() => label !== product.label && patch.mutate({ label })}
        aria-label="Ürün notu"
      />
      <span className={styles.spacer} />
      <Switch
        label="Otomatik pilot"
        checked={product.autopilot}
        onChange={(on) => autopilot.mutate(on)}
        disabled={Boolean(product.archivedAt)}
      />
      <Button size="sm" icon={Star} onClick={() => star.mutate()} disabled={star.isPending} aria-pressed={product.bestSeller} className={product.bestSeller ? styles.starOn : ""}>
        {product.bestSeller ? "Best seller" : "Best seller yap"}
      </Button>
      <Button size="sm" icon={product.archivedAt ? ArchiveRestore : Archive} onClick={() => archive.mutate()}>
        {product.archivedAt ? "Arşivden çıkar" : "Arşivle"}
      </Button>
      <Button size="sm" variant="ghost" icon={Trash2} onClick={remove} aria-label="Sil" title="Sil" />
    </header>
  );
}

function ArtworkViewer({ product }) {
  const [active, setActive] = useState(0);
  const art = product.artworks[Math.min(active, product.artworks.length - 1)];
  return (
    <aside className={styles.viewer}>
      <div className={`${styles.stage} ${styles[product.orientation]}`}>
        <img src={art.thumbUrl} alt={`Parça ${art.position}`} />
      </div>
      <p className={styles.dims}>
        Parça {art.position}
        {art.setIndex ? ` · Set ${art.setIndex}` : ""} · {art.width}×{art.height} px{art.upscaled ? " · upscale hazır" : ""}
      </p>
      {product.artworks.length > 1 && (
        <div className={styles.pieces}>
          {product.artworks.map((a, i) => (
            <button key={a.position} type="button" className={i === active ? styles.pieceActive : undefined} onClick={() => setActive(i)} aria-label={`Parça ${a.position}`}>
              <img src={a.thumbUrl} alt="" />
            </button>
          ))}
        </div>
      )}
      {product.videoUrl && (
        <video className={styles.video} src={product.videoUrl} controls muted loop playsInline preload="metadata" />
      )}
    </aside>
  );
}

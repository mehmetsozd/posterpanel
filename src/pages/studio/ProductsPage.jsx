import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Archive, ArchiveRestore, CloudUpload, Hammer, Link2, MessageSquareText, Pencil, RefreshCw, Shapes, Sparkles, Star, Wand2, X } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api.js";
import { batchApi, flowKeys, useAction } from "../../lib/flow.js";
import { timeAgo } from "../../lib/format.js";
import { ORIENTATION_LABELS, SET_LABELS, STATE_META, productState, studioApi, useProductMutation, useProducts } from "../../lib/studio.js";
import { useToast } from "../../lib/toast.jsx";
import { Button } from "../../components/ui/Button.jsx";
import { Modal } from "../../components/ui/controls.jsx";
import { Artwork, Chip, Empty, IconButton, Page, PageHead, Pipeline, SearchInput, SelectDot, Tabs } from "../../components/kit.jsx";
import styles from "./ProductsPage.module.css";

const VIEWS = [
  { value: "active", label: "Üretimde", icon: Hammer },
  { value: "sent", label: "Drive'da", icon: CloudUpload },
  { value: "bestseller", label: "Best seller", icon: Star },
  { value: "archived", label: "Arşiv", icon: Archive }
];

const EMPTY = {
  active: { title: "Üretimde ürün yok", text: "Otomasyon sayfasından tasarım yükle ya da Remix ile arşivdeki ürünlerin yeni versiyonunu üret." },
  sent: { title: "Henüz Drive'a gönderilmiş ürün yok", text: "Otomasyonu tamamlanan ürünler burada görünür; Windows paneli onları buradan alıp Etsy'de yayınlar." },
  bestseller: { title: "Best seller işaretli ürün yok", text: "İyi satan ürünlerin kartındaki yıldıza bas; burada toplanır ve dijital teslim mesajını tek tıkla kopyalarsın." },
  archived: { title: "Arşiv boş", text: "Arşivlenen ürünler dosyalarıyla birlikte burada durur." }
};

export function ProductsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const view = VIEWS.some((v) => v.value === params.get("gorunum")) ? params.get("gorunum") : "active";
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(() => new Set());
  const [messageOpen, setMessageOpen] = useState(false);
  const searching = query.trim().length > 0;
  const { data, isLoading, error } = useProducts(view, query);
  const products = data?.products || [];
  const counts = data?.counts || {};
  const message = useQuery({ queryKey: flowKeys.deliveryMessage, queryFn: () => api.get("/api/studio/delivery-message"), staleTime: 5 * 60_000 });

  // What the Windows machine did with our products comes back through Drive.
  const sync = useAction((force) => studioApi.syncPublishStatus(force), {
    invalidate: [["products"], flowKeys.overview],
    success: (result, force) => (force ? (result.error ? null : `Yayın durumu güncel · ${result.published} ürün Etsy'de.`) : null),
    onDone: (result, force) => force && result.error && toast.error(result.error)
  });
  useEffect(() => {
    sync.mutate(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => setSelected(new Set()), [view, query]);

  const toggle = (code, on) =>
    setSelected((prev) => {
      const next = new Set(prev);
      on ? next.add(code) : next.delete(code);
      return next;
    });
  const codes = [...selected];
  const done = () => {
    setSelected(new Set());
    queryClient.invalidateQueries({ queryKey: ["products"] });
    queryClient.invalidateQueries({ queryKey: flowKeys.overview });
  };

  const bulk = useAction((action) => studioApi.bulk(codes, action), {
    onDone: ({ results }) => {
      const failed = results.filter((r) => !r.ok);
      if (failed.length) toast.error(`${failed.length} ürün atlandı: ${failed[0].code} — ${failed[0].error}`);
      else toast.show(`${results.length} ürün güncellendi.`);
      done();
    }
  });
  const toBatch = useAction(() => batchApi.fromSelection(codes), {
    onDone: ({ batch }) => {
      done();
      navigate(`/otomasyon/${batch.id}`);
    }
  });

  const tabs = useMemo(() => VIEWS.map((v) => ({ ...v, count: counts[v.value] })), [counts]);
  const allSelected = products.length > 0 && products.every((p) => selected.has(p.code));

  return (
    <Page>
      <PageHead title="Ürünler" sub="Bu mağaza için hazırlanan her ürün. Bir ürün = bir Etsy listing'i (tekli, 2'li ya da 3'lü set); kodu aynı zamanda SKU'su.">
        <Button icon={RefreshCw} onClick={() => sync.mutate(true)} disabled={sync.isPending} title="Windows panelinin Drive'a yazdığı yayın kayıtlarını oku">
          Yayın durumunu yenile
        </Button>
      </PageHead>

      <div className="k-toolbar">
        <Tabs label="Görünüm" value={searching ? null : view} onChange={(v) => (setQuery(""), setParams(v === "active" ? {} : { gorunum: v }))} options={tabs} />
        <span className="k-spacer" />
        {view === "bestseller" && !searching && (
          <Button icon={Pencil} onClick={() => setMessageOpen(true)}>
            Teslim mesajı
          </Button>
        )}
        <SearchInput value={query} onChange={setQuery} placeholder="Kod (SKU), başlık, tag ya da not…" label="Ürün ara" />
        {products.length > 0 && (
          <Button variant="ghost" onClick={() => setSelected(allSelected ? new Set() : new Set(products.map((p) => p.code)))}>
            {allSelected ? "Seçimi kaldır" : "Hepsini seç"}
          </Button>
        )}
      </div>

      {error ? (
        <Empty icon={X} title="Ürünler yüklenemedi">{error.message}</Empty>
      ) : isLoading ? (
        <p className="k-muted">Yükleniyor…</p>
      ) : products.length === 0 ? (
        <Empty
          icon={Shapes}
          title={searching ? "Eşleşen ürün yok" : EMPTY[view].title}
          action={
            !searching &&
            view === "active" && (
              <div className="k-row">
                <Button as={Link} to="/otomasyon" variant="primary" icon={Wand2}>
                  Tasarım yükle
                </Button>
                <Button as={Link} to="/remix" icon={Sparkles}>
                  Remix üret
                </Button>
              </div>
            )
          }
        >
          {searching ? `"${query.trim()}" için sonuç bulunamadı.` : EMPTY[view].text}
        </Empty>
      ) : (
        <ul className={styles.grid}>
          {products.map((product) => (
            <li key={product.code}>
              <ProductTile
                product={product}
                selected={selected.has(product.code)}
                onSelect={(on) => toggle(product.code, on)}
                deliveryText={view === "bestseller" || product.bestSeller ? message.data?.text : null}
              />
            </li>
          ))}
        </ul>
      )}

      {codes.length > 0 && (
        <div className="k-actionbar" role="region" aria-label="Toplu işlemler">
          <span className="k-actionbar-count">{codes.length} ürün seçili</span>
          {view !== "archived" && (
            <Button variant="primary" icon={Wand2} onClick={() => toBatch.mutate()} disabled={toBatch.isPending} title="Seçilenleri bir partiye alıp mockup seçimine geç">
              Otomasyona al
            </Button>
          )}
          <Button icon={Star} onClick={() => bulk.mutate("bestseller")} disabled={bulk.isPending}>
            Best seller
          </Button>
          {view === "archived" ? (
            <Button icon={ArchiveRestore} onClick={() => bulk.mutate("unarchive")} disabled={bulk.isPending}>
              Arşivden çıkar
            </Button>
          ) : (
            <Button icon={Archive} onClick={() => bulk.mutate("archive")} disabled={bulk.isPending}>
              Arşivle
            </Button>
          )}
          <IconButton icon={X} label="Seçimi temizle" onClick={() => setSelected(new Set())} />
        </div>
      )}

      <DeliveryMessageModal open={messageOpen} onClose={() => setMessageOpen(false)} current={message.data} />
    </Page>
  );
}

function ProductTile({ product, selected, onSelect, deliveryText }) {
  const toast = useToast();
  const star = useProductMutation(() => studioApi.bestSeller(product.code, !product.bestSeller));
  const state = productState(product);
  const meta = STATE_META[state];
  const copy = async (text, done) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.show(done);
    } catch {
      toast.error("Panoya kopyalanamadı.");
    }
  };

  return (
    <article className={`k-tile ${styles.tile}`} data-selected={selected ? "true" : "false"}>
      <div className="k-tile-media">
        <Link to={`/urunler/${product.code}`} aria-label={`${product.code} detayını aç`}>
          <Artwork pieces={product.artworks.map((a) => a.thumbUrl)} orientation={product.orientation} />
        </Link>
        <SelectDot checked={selected} onChange={onSelect} label={`${product.code} seç`} />
        <div className="k-tile-badges">
          <Chip tone="overlay">{meta.label}</Chip>
        </div>
        <div className="k-tile-foot">
          {product.origin?.type === "remix" && (
            <Chip tone="overlay" icon={Sparkles} title={`Arşivdeki #${product.origin.sourceId} ürününün yeni versiyonu`}>
              Remix
            </Chip>
          )}
          {product.publish && <Chip tone="overlay">{product.publish.state === "active" ? "Etsy'de yayında" : "Etsy'de taslak"}</Chip>}
        </div>
      </div>

      <div className={styles.meta}>
        <div className="k-row k-row--nowrap">
          <Link to={`/urunler/${product.code}`} className={`k-mono ${styles.code}`}>
            {product.code}
          </Link>
          <span className="k-faint">
            {SET_LABELS[product.setSize]} · {ORIENTATION_LABELS[product.orientation]}
          </span>
          <span className="k-spacer" />
          <IconButton icon={Star} label={product.bestSeller ? "Best seller işaretini kaldır" : "Best seller olarak işaretle"} on={product.bestSeller} onClick={() => star.mutate()} disabled={star.isPending} />
        </div>
        <p className={styles.title} title={product.content.title || product.label}>
          {product.content.title || product.label || <span className="k-faint">Başlık henüz yok · {timeAgo(product.createdAt)}</span>}
        </p>
        <Pipeline stages={product.stages} />
        {deliveryText && (
          <div className="k-row">
            <Button
              size="sm"
              icon={MessageSquareText}
              disabled={!product.deliveryUrl}
              title={product.deliveryUrl ? "Dijital alıcıya gönderilecek mesajı Drive linkiyle kopyala" : "Ürün henüz Drive'a gönderilmedi"}
              onClick={() => copy(deliveryText.replaceAll("{link}", product.deliveryUrl), "Teslim mesajı kopyalandı.")}
            >
              Mesajı kopyala
            </Button>
            <Button size="sm" variant="ghost" icon={Link2} disabled={!product.deliveryUrl} onClick={() => copy(product.deliveryUrl, "Drive linki kopyalandı.")}>
              Link
            </Button>
          </div>
        )}
      </div>
    </article>
  );
}

function DeliveryMessageModal({ open, onClose, current }) {
  const [text, setText] = useState("");
  useEffect(() => {
    if (open) setText(current?.text || "");
  }, [open, current]);
  const save = useAction((body) => api.put("/api/studio/delivery-message", body), { invalidate: [flowKeys.deliveryMessage], success: "Teslim mesajı kaydedildi.", onDone: onClose });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Dijital teslim mesajı"
      footer={
        <>
          <Button variant="ghost" onClick={() => save.mutate({ reset: true })} disabled={save.isPending || !current?.custom}>
            Varsayılana dön
          </Button>
          <Button variant="primary" onClick={() => save.mutate({ text })} disabled={save.isPending}>
            Kaydet
          </Button>
        </>
      }
    >
      <div className="k-stack">
        <p className="k-muted">
          Dijital indirme satın alan müşteriye Etsy mesajıyla gönderdiğin metin. <code>{"{link}"}</code> yazan yere ürünün Drive klasör linki konur.
        </p>
        <textarea className="k-input" rows={16} value={text} onChange={(e) => setText(e.target.value)} aria-label="Teslim mesajı" />
      </div>
    </Modal>
  );
}

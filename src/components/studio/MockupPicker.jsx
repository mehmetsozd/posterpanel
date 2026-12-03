import { useEffect, useMemo, useState } from "react";
import { Star } from "lucide-react";
import { studioApi, useLibrary, useProductMutation } from "../../lib/studio.js";
import { Button } from "../ui/Button.jsx";
import { Modal, Segmented, Switch, inputClass } from "../ui/controls.jsx";
import styles from "./MockupPicker.module.css";

const MAX = 20;
const keyOf = (item) => `${item.target}|${item.mockupId}`;

// Click order = listing image order. Only this shop's enabled mockups with a
// matching orientation and set size are offered. Multi products pick per
// target: a set (3-frame mockups) or one image (single-frame mockups); their
// ready images stay in the list untouched.
export function MockupPicker({ product, open, onClose }) {
  const multi = product.kind === "multi";
  const [picked, setPicked] = useState([]);
  const [query, setQuery] = useState("");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [tab, setTab] = useState(multi ? `set:${product.sets[0]?.index ?? 1}` : "all");
  const [singleArt, setSingleArt] = useState(product.artworks[0]?.position);
  const target = tab === "single" ? `art:${singleArt}` : tab;
  const setSize = !multi ? product.setSize : tab === "single" ? 1 : 3;
  const { data, isLoading } = useLibrary({ orientation: product.orientation, setSize, onlyEnabled: "1" });
  const save = useProductMutation((items) => studioApi.setListingImages(product.code, items), { successMessage: "Mockup seçimi kaydedildi." });

  // Seed only when the dialog opens: live product updates (job progress) must
  // not wipe picks the operator is in the middle of making.
  useEffect(() => {
    if (open) setPicked(product.mockups.map((m) => ({ target: m.target, mockupId: m.mockupId })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const tabs = multi
    ? [
        ...product.sets.map((s) => ({ value: `set:${s.index}`, label: `Set ${s.index}`, count: picked.filter((p) => p.target === `set:${s.index}`).length })),
        { value: "single", label: "Tekli", count: picked.filter((p) => p.target.startsWith("art:")).length }
      ]
    : null;

  const visible = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("tr");
    return (data?.mockups || [])
      .filter((m) => !favoritesOnly || m.favorite)
      .filter((m) => !q || m.name.toLocaleLowerCase("tr").includes(q));
  }, [data, query, favoritesOnly]);

  const toggle = (mockupId) => {
    const item = { target, mockupId };
    setPicked((prev) =>
      prev.some((p) => keyOf(p) === keyOf(item)) ? prev.filter((p) => keyOf(p) !== keyOf(item)) : prev.length >= MAX ? prev : [...prev, item]
    );
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={`Mockup seç — ${product.code}`}
      footer={
        <>
          <span className={styles.count}>
            {picked.length}/{MAX} görsel · tıklama sırası = listing sırası
            {multi && product.readyImages.length > 0 ? ` · ${product.readyImages.length} hazır görsel dahil` : ""}
          </span>
          <div className={styles.footerActions}>
            <Button variant="ghost" onClick={() => setPicked((prev) => prev.filter((p) => p.mockupId == null))}>Temizle</Button>
            <Button
              variant="primary"
              disabled={save.isPending}
              onClick={() => save.mutate(picked, { onSuccess: onClose })}
            >
              Kaydet
            </Button>
          </div>
        </>
      }
    >
      {multi && (
        <div className={styles.targets}>
          <Segmented label="Hedef" value={tab} onChange={setTab} options={tabs} />
          {tab === "single" && (
            <div className={styles.arts} role="radiogroup" aria-label="Tekli mockup görseli">
              {product.artworks.map((a) => (
                <button
                  key={a.position}
                  type="button"
                  role="radio"
                  aria-checked={singleArt === a.position}
                  className={singleArt === a.position ? styles.artActive : undefined}
                  onClick={() => setSingleArt(a.position)}
                  title={`Görsel ${a.position} · Set ${a.setIndex}`}
                >
                  <img src={a.thumbUrl} alt={`Görsel ${a.position}`} />
                  <span>{a.position}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className={styles.toolbar}>
        <input
          className={inputClass}
          placeholder="İsimle ara…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Mockup ara"
        />
        <Switch label="Sadece favoriler" checked={favoritesOnly} onChange={setFavoritesOnly} />
        <span className={styles.count}>{visible.length} mockup</span>
      </div>

      {isLoading ? (
        <p className={styles.count}>Kütüphane yükleniyor…</p>
      ) : visible.length === 0 ? (
        <p className={styles.count}>
          Bu yön ve {setSize === 1 ? "tekli" : `${setSize}'lü`} mockup için etkin mockup yok. Mockup Kütüphanesi'nden etkinleştirebilirsin.
        </p>
      ) : (
        <ul className={styles.grid}>
          {visible.map((m) => {
            const order = picked.findIndex((p) => p.target === target && p.mockupId === m.id);
            return (
              <li key={m.id}>
                <button
                  type="button"
                  className={`${styles.card} ${order >= 0 ? styles.picked : ""}`}
                  onClick={() => toggle(m.id)}
                  aria-pressed={order >= 0}
                  aria-label={`${m.name}${order >= 0 ? `, sıra ${order + 1}` : ""}`}
                >
                  <img src={m.thumbUrl} alt="" loading="lazy" />
                  {order >= 0 && <span className={styles.order}>{order + 1}</span>}
                  {m.favorite && <Star size={12} className={styles.star} aria-hidden="true" />}
                  <span className={styles.name}>{m.name}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Modal>
  );
}

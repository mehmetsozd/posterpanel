import { useState } from "react";
import { ChevronLeft, ChevronRight, Dices, LayoutGrid, Play, X } from "lucide-react";
import { studioApi, useProductMutation } from "../../lib/studio.js";
import { Button } from "../ui/Button.jsx";
import { Modal } from "../ui/controls.jsx";
import { StatusIcon } from "../ui/Status.jsx";
import { MockupPicker } from "./MockupPicker.jsx";
import styles from "./MockupPanel.module.css";

export function MockupPanel({ product, pickerOpen, setPickerOpen }) {
  const [preview, setPreview] = useState(null);
  const random = useProductMutation(() => studioApi.randomMockups(product.code, 8));
  const render = useProductMutation(() => studioApi.runStage(product.code, "mockups"));
  const reorder = useProductMutation((items) => studioApi.setListingImages(product.code, items));
  const stage = product.stages.mockups;
  const busy = stage.status === "queued" || stage.status === "running";
  const pending = product.mockups.filter((m) => m.status !== "done").length;
  const multi = product.kind === "multi";

  const items = product.mockups.map((m) => ({ target: m.target, mockupId: m.mockupId }));
  const move = (index, delta) => {
    const next = [...items];
    const [item] = next.splice(index, 1);
    next.splice(index + delta, 0, item);
    reorder.mutate(next);
  };
  const remove = (index) => reorder.mutate(items.filter((_, i) => i !== index));

  return (
    <div className={styles.panel}>
      <div className={styles.toolbar}>
        <Button size="sm" icon={LayoutGrid} onClick={() => setPickerOpen(true)} disabled={busy}>
          Seç
        </Button>
        {!multi && (
          <Button size="sm" icon={Dices} onClick={() => random.mutate()} disabled={busy || random.isPending} title="Favoriler önce, rastgele 8 mockup">
            Rastgele 8
          </Button>
        )}
        <span className={styles.spacer} />
        {product.mockups.length > 0 && pending > 0 && (
          <Button size="sm" variant="primary" icon={Play} onClick={() => render.mutate()} disabled={busy || render.isPending}>
            {pending} mockup render et
          </Button>
        )}
      </div>

      {product.mockups.length === 0 ? (
        <p className={styles.empty}>
          {multi
            ? "Henüz mockup seçilmedi. Seç'e basıp her set için 3'lü, istediğin görseller için tekli mockup seç."
            : "Henüz mockup seçilmedi. Listing'in ilk görseli seçimdeki ilk mockup olur."}
        </p>
      ) : (
        <ol className={styles.grid}>
          {product.mockups.map((m, index) => (
            <li key={m.id} className={styles.card}>
              <button
                type="button"
                className={styles.imageButton}
                onClick={() => m.renderedUrl && setPreview(m)}
                disabled={!m.renderedUrl}
                aria-label={`${m.position}. ${m.name}${m.renderedUrl ? " — büyüt" : ""}`}
              >
                <img src={m.thumbUrl || m.libraryThumbUrl} alt="" loading="lazy" className={m.status === "done" ? undefined : styles.dim} />
              </button>
              <span className={styles.position}>{m.position}</span>
              {m.targetLabel && <span className={styles.target}>{m.targetLabel}</span>}
              <div className={styles.meta}>
                <StatusIcon status={m.status === "pending" ? "queued" : m.status} size={13} />
                <span className={styles.name} title={m.error || m.name}>{m.name}</span>
              </div>
              <div className={styles.cardActions}>
                <button type="button" onClick={() => move(index, -1)} disabled={busy || reorder.isPending || index === 0} aria-label="Öne al">
                  <ChevronLeft size={14} aria-hidden="true" />
                </button>
                <button type="button" onClick={() => move(index, 1)} disabled={busy || reorder.isPending || index === items.length - 1} aria-label="Arkaya al">
                  <ChevronRight size={14} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => remove(index)}
                  disabled={busy || reorder.isPending}
                  aria-label={`${m.name} kaldır`}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ol>
      )}

      <MockupPicker product={product} open={pickerOpen} onClose={() => setPickerOpen(false)} />
      <Modal open={Boolean(preview)} onClose={() => setPreview(null)} wide title={preview ? `${preview.position}. ${preview.name}` : ""}>
        {preview && <img src={preview.renderedUrl} alt={preview.name} className={styles.full} />}
      </Modal>
    </div>
  );
}

import { useEffect, useMemo, useState } from "react";
import { FileJson, ListOrdered, RotateCcw, Save } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api.js";
import { PRICE_KEY_LABELS, usePricing } from "../../lib/publisher.js";
import { useToast } from "../../lib/toast.jsx";
import { Button } from "../ui/Button.jsx";
import { Segmented } from "../ui/controls.jsx";
import { VariationsDialog, ImportDialog } from "./PricingDialogs.jsx";
import styles from "./PricingEditor.module.css";

const KEYS = ["1", "2", "3", "square"];

function countEnabled(draft, key) {
  return draft.sizes.reduce((n, s) => n + draft.frames.filter((f) => draft.tables[key]?.[s]?.[f] != null && draft.tables[key][s][f] !== "").length, 0);
}

export function PricingEditor() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data } = usePricing();
  const [draft, setDraft] = useState(null);
  const [key, setKey] = useState("1");
  const [dirty, setDirty] = useState(false);
  const [dialog, setDialog] = useState(null);

  useEffect(() => {
    if (data && !dirty) setDraft(structuredClone({ sizes: data.sizes, frames: data.frames, tables: data.tables, labels: data.labels }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const mutate = useMutation({
    mutationFn: ({ url, method = "put", body }) => api[method](url, body),
    onSuccess: (next, vars) => {
      queryClient.setQueryData(["pricing"], next);
      setDraft(structuredClone({ sizes: next.sizes, frames: next.frames, tables: next.tables, labels: next.labels }));
      setDirty(false);
      setDialog(null);
      toast.show(vars.message);
    },
    onError: (e) => toast.error(e.message)
  });

  const table = draft?.tables[key];
  const minPrice = useMemo(() => {
    if (!table) return null;
    const prices = draft.sizes.flatMap((s) => draft.frames.map((f) => Number(table[s]?.[f]))).filter((p) => p > 0);
    return prices.length ? Math.min(...prices) : null;
  }, [draft, table]);

  if (!draft) return <p className={styles.muted}>Yükleniyor…</p>;

  const setCell = (size, frame, value) => {
    setDraft((d) => {
      const next = structuredClone(d);
      next.tables[key][size][frame] = value === "" ? null : value;
      return next;
    });
    setDirty(true);
  };

  const fillColumn = (frame) => {
    const value = window.prompt(`"${frame}" sütunundaki tüm boyutlara yazılacak fiyat (boş bırakırsan sütun kapanır):`);
    if (value === null) return;
    const clean = value.trim().replace(",", ".");
    if (clean && !(Number(clean) > 0)) return toast.error("Geçersiz fiyat.");
    setDraft((d) => {
      const next = structuredClone(d);
      for (const size of next.sizes) next.tables[key][size][frame] = clean || null;
      return next;
    });
    setDirty(true);
  };

  const save = () => mutate.mutate({ url: "/api/listing-settings/pricing", body: draft, message: "Fiyatlar kaydedildi." });

  return (
    <div className={styles.editor}>
      <div className={styles.toolbar}>
        <Segmented
          label="Ürün türü"
          value={key}
          onChange={setKey}
          options={KEYS.map((k) => ({ value: k, label: PRICE_KEY_LABELS[k], count: countEnabled(draft, k) }))}
        />
        <span className={styles.spacer} />
        <Button size="sm" icon={ListOrdered} onClick={() => setDialog("variations")}>Boyut / çerçeve listesi</Button>
        <Button size="sm" icon={FileJson} onClick={() => setDialog("import")}>Toplu yapıştır</Button>
        {data.custom && (
          <Button
            size="sm"
            variant="ghost"
            icon={RotateCcw}
            onClick={() =>
              window.confirm("Tüm fiyatlar varsayılan tabloya dönsün mü?") &&
              mutate.mutate({ url: "/api/listing-settings/pricing/reset", method: "post", message: "Varsayılan fiyatlara dönüldü." })
            }
          >
            Varsayılan
          </Button>
        )}
      </div>

      <p className={styles.muted}>
        Boş hücre = o kombinasyon satılmaz. Fiyatlar mağaza para biriminde. Listing'in vitrin fiyatı bu tablodaki en düşük fiyat olur
        {minPrice != null ? ` (${minPrice})` : ""}.
        {countEnabled(draft, key) === 0 && ` ${PRICE_KEY_LABELS[key]} tablosu boş — bu türde ürün yayınlanamaz.`}
      </p>

      <div className={styles.scroll}>
        <table className={styles.grid}>
          <thead>
            <tr>
              <th scope="col" className={styles.corner}>{draft.labels.size} \ {draft.labels.frame}</th>
              {draft.frames.map((frame) => (
                <th key={frame} scope="col">
                  <button type="button" className={styles.colHead} onClick={() => fillColumn(frame)} title="Sütunu tek fiyatla doldur">
                    {frame}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {draft.sizes.map((size) => (
              <tr key={size}>
                <th scope="row">{size}</th>
                {draft.frames.map((frame) => {
                  const value = table[size]?.[frame];
                  return (
                    <td key={frame}>
                      <input
                        className={`${styles.cell} ${value == null || value === "" ? styles.off : ""}`}
                        inputMode="decimal"
                        value={value ?? ""}
                        placeholder="—"
                        onChange={(e) => setCell(size, frame, e.target.value.replace(",", "."))}
                        aria-label={`${PRICE_KEY_LABELS[key]} · ${size} · ${frame}`}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className={styles.footer}>
        <span className={dirty ? styles.dirty : styles.muted}>{dirty ? "Kaydedilmemiş değişiklik var" : "Kaydedildi"}</span>
        {dirty && (
          <Button variant="ghost" onClick={() => { setDirty(false); setDraft(structuredClone({ sizes: data.sizes, frames: data.frames, tables: data.tables, labels: data.labels })); }}>
            Vazgeç
          </Button>
        )}
        <Button variant="primary" icon={Save} onClick={save} disabled={!dirty || mutate.isPending}>Kaydet</Button>
      </div>

      <VariationsDialog
        open={dialog === "variations"}
        draft={draft}
        onClose={() => setDialog(null)}
        onSave={(next) => mutate.mutate({ url: "/api/listing-settings/pricing", body: { ...draft, ...next }, message: "Boyut / çerçeve listesi güncellendi." })}
      />
      <ImportDialog
        open={dialog === "import"}
        onClose={() => setDialog(null)}
        onImport={(body) => mutate.mutate({ url: "/api/listing-settings/pricing/import", method: "post", body, message: "Fiyat tablosu içe aktarıldı." })}
      />
    </div>
  );
}

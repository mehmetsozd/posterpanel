import { useEffect, useState } from "react";
import { Button } from "../ui/Button.jsx";
import { Field, Modal, inputClass } from "../ui/controls.jsx";
import styles from "./PricingEditor.module.css";

// Edit the ordered size / frame lists (one per line). Renaming a value drops
// the prices stored under the old name — the dialog says so.
export function VariationsDialog({ open, draft, onClose, onSave }) {
  const [sizes, setSizes] = useState("");
  const [frames, setFrames] = useState("");
  const [labels, setLabels] = useState({ size: "", frame: "" });

  useEffect(() => {
    if (!open) return;
    setSizes(draft.sizes.join("\n"));
    setFrames(draft.frames.join("\n"));
    setLabels(draft.labels);
  }, [open, draft]);

  const lines = (text) => text.split("\n").map((l) => l.trim()).filter(Boolean);

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title="Boyut ve çerçeve listesi"
      footer={
        <>
          <span className={styles.muted}>Sıra = Etsy'deki açılır menü sırası. Adı değişen satırın fiyatları silinir.</span>
          <Button variant="primary" onClick={() => onSave({ sizes: lines(sizes), frames: lines(frames), labels })}>Kaydet</Button>
        </>
      }
    >
      <div className={styles.dialogGrid}>
        <Field label="Varyasyon adı (boyut)" htmlFor="lbl-size">
          <input id="lbl-size" className={inputClass} value={labels.size} onChange={(e) => setLabels((l) => ({ ...l, size: e.target.value }))} />
        </Field>
        <Field label="Varyasyon adı (çerçeve)" htmlFor="lbl-frame">
          <input id="lbl-frame" className={inputClass} value={labels.frame} onChange={(e) => setLabels((l) => ({ ...l, frame: e.target.value }))} />
        </Field>
        <Field label={`Boyutlar (${lines(sizes).length})`} htmlFor="v-sizes" hint="Her satıra bir boyut.">
          <textarea id="v-sizes" className={`${inputClass} ${styles.mono}`} rows={18} value={sizes} onChange={(e) => setSizes(e.target.value)} />
        </Field>
        <Field label={`Çerçeveler (${lines(frames).length})`} htmlFor="v-frames" hint="Her satıra bir seçenek.">
          <textarea id="v-frames" className={`${inputClass} ${styles.mono}`} rows={18} value={frames} onChange={(e) => setFrames(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

// Paste the poster-otomasyon style .env lines (ETSY_PRICE_TABLE, ETSY_SIZES,
// ETSY_FRAME / ETSY_PAPER_QUALITIES) and the table is rebuilt from them.
export function ImportDialog({ open, onClose, onImport }) {
  const [text, setText] = useState("");
  useEffect(() => {
    if (open) setText("");
  }, [open]);

  const value = (name) => text.match(new RegExp(`^\\s*${name}\\s*=\\s*(.+)$`, "m"))?.[1]?.trim() || "";
  const parsed = {
    priceTable: value("ETSY_PRICE_TABLE"),
    sizes: value("ETSY_SIZES"),
    frames: value("ETSY_FRAME") || value("ETSY_FRAMES") || value("ETSY_PAPER_QUALITIES")
  };
  const ready = parsed.priceTable && parsed.sizes && parsed.frames;

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title="Fiyat tablosunu toplu yapıştır"
      footer={
        <>
          <span className={styles.muted}>
            {ready ? "Üç satır da bulundu." : "ETSY_PRICE_TABLE, ETSY_SIZES ve ETSY_FRAME satırları gerekli."} Mevcut tablo bununla değişir.
          </span>
          <Button variant="primary" disabled={!ready} onClick={() => onImport(parsed)}>İçe aktar</Button>
        </>
      }
    >
      <textarea
        className={`${inputClass} ${styles.mono}`}
        rows={16}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={"ETSY_PRICE_TABLE={...}\nETSY_SIZES=Digital Download|13×18 cm - 5×7”|...\nETSY_FRAME=Digital Download|No Frame|..."}
        aria-label="Fiyat satırları"
        spellCheck={false}
      />
    </Modal>
  );
}

import { useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ImagePlus, Trash2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api.js";
import { useStaticImages } from "../../lib/publisher.js";
import { useToast } from "../../lib/toast.jsx";
import { Button } from "../ui/Button.jsx";
import styles from "./StaticImages.module.css";

const MAX = 5;

export function StaticImages() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const { data: images = [] } = useStaticImages();

  const run = async (fn, message) => {
    setBusy(true);
    try {
      const { images: next } = await fn();
      queryClient.setQueryData(["static-images"], next);
      if (message) toast.show(message);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  const upload = (file) => {
    const form = new FormData();
    form.append("file", file);
    run(() => api.post("/api/listing-settings/static-images", form), "Görsel eklendi (metadata temizlendi).");
  };

  const move = (index, delta) => {
    const ids = images.map((i) => i.id);
    const [item] = ids.splice(index, 1);
    ids.splice(index + delta, 0, item);
    run(() => api.put("/api/listing-settings/static-images/order", { ids }));
  };

  return (
    <div className={styles.wrap}>
      <p className={styles.muted}>
        Her listing'de mockup'lardan sonra, bu sırayla eklenir. Etsy en fazla 20 görsel kabul ediyor; gerekirse son mockup'lar kırpılır.
        Yüklenen dosyanın metadata'sı (Photoshop, EXIF, C2PA…) otomatik silinir.
      </p>
      <ul className={styles.grid}>
        {images.map((img, index) => (
          <li key={img.id} className={styles.card}>
            <img src={img.url} alt={`Sabit görsel ${index + 1}`} />
            <div className={styles.meta}>
              <span className={styles.order}>{index + 1}</span>
              <span className={styles.dims}>
                {img.width}×{img.height} · {(img.bytes / 1024 / 1024).toFixed(1)} MB
              </span>
              <Button size="sm" variant="ghost" icon={ArrowLeft} disabled={busy || index === 0} onClick={() => move(index, -1)} aria-label="Öne al" />
              <Button size="sm" variant="ghost" icon={ArrowRight} disabled={busy || index === images.length - 1} onClick={() => move(index, 1)} aria-label="Arkaya al" />
              <Button
                size="sm"
                variant="ghost"
                icon={Trash2}
                disabled={busy}
                onClick={() => window.confirm("Bu sabit görsel silinsin mi?") && run(() => api.del(`/api/listing-settings/static-images/${img.id}`), "Görsel silindi.")}
                aria-label="Sil"
              />
            </div>
          </li>
        ))}
        {images.length < MAX && (
          <li>
            <button type="button" className={styles.add} onClick={() => inputRef.current?.click()} disabled={busy}>
              <ImagePlus size={22} aria-hidden="true" />
              {busy ? "Yükleniyor…" : "Görsel ekle"}
              <span>JPG ya da PNG</span>
            </button>
          </li>
        )}
      </ul>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png"
        hidden
        onChange={(e) => {
          if (e.target.files?.[0]) upload(e.target.files[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}

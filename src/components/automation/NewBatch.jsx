import { useEffect, useMemo, useRef, useState } from "react";
import { Film, ImagePlus, Maximize2, Upload, X } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { uploadProducts } from "../../lib/studio.js";
import { useToast } from "../../lib/toast.jsx";
import { Button } from "../ui/Button.jsx";
import { Switch } from "../ui/controls.jsx";
import { Choices, Progress } from "../kit.jsx";
import styles from "./automation.module.css";

const SET_OPTIONS = [
  { value: 1, label: "Tekli", hint: "Her görsel ayrı bir ürün" },
  { value: 2, label: "2'li set", hint: "Sırayla ikişer görsel bir ürün" },
  { value: 3, label: "3'lü set", hint: "Sırayla üçer görsel bir ürün" }
];
const ACCEPT = ["image/jpeg", "image/png", "image/webp"];
const collator = new Intl.Collator("tr", { numeric: true });

// Step 1 of an automation: drop the artwork, say how it groups into products.
// File names never leave the browser; order here = order of pieces in a set.
export function NewBatch({ onCreated }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const inputRef = useRef(null);
  const dragIndex = useRef(null);
  const [files, setFiles] = useState([]);
  const [setSize, setSetSize] = useState(1);
  const [video, setVideo] = useState(true);
  const [upscale, setUpscale] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState(null);

  const previews = useMemo(() => files.map((file) => ({ file, url: URL.createObjectURL(file) })), [files]);
  useEffect(() => () => previews.forEach((p) => URL.revokeObjectURL(p.url)), [previews]);

  const groups = [];
  for (let i = 0; i < previews.length; i += setSize) groups.push(previews.slice(i, i + setSize).map((p, k) => ({ ...p, index: i + k })));
  const remainder = files.length % setSize;
  const uploading = progress !== null;
  const productCount = Math.floor(files.length / setSize);

  const add = (list) => {
    const images = [...list].filter((f) => ACCEPT.includes(f.type));
    if (images.length < list.length) toast.error("Sadece JPG, PNG ve WebP kabul ediliyor.");
    setFiles((prev) => [...prev, ...images.sort((a, b) => collator.compare(a.name, b.name))]);
  };

  const move = (from, to) => {
    if (from == null || from === to) return;
    setFiles((prev) => {
      const next = [...prev];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
  };

  const submit = async () => {
    setProgress(0);
    try {
      const { products, batchId } = await uploadProducts(files, setSize, setProgress, { skipVideo: !video, skipUpscale: !upscale });
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["batches"] });
      queryClient.invalidateQueries({ queryKey: ["overview"] });
      setFiles([]);
      toast.show(`${products.length} ürün oluşturuldu. Şimdi mockup'ları seç.`);
      onCreated(batchId);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setProgress(null);
    }
  };

  return (
    <div className={styles.newBatch}>
      <Choices label="Ürün tipi" value={setSize} onChange={setSetSize} options={SET_OPTIONS} />

      <div
        className={styles.drop}
        data-dragging={dragging ? "true" : "false"}
        data-filled={files.length ? "true" : "false"}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          if (!e.dataTransfer.files.length) return;
          e.preventDefault();
          setDragging(false);
          add(e.dataTransfer.files);
        }}
      >
        <input ref={inputRef} type="file" accept={ACCEPT.join(",")} multiple hidden onChange={(e) => (add(e.target.files), (e.target.value = ""))} />
        {files.length === 0 ? (
          <button type="button" className={styles.dropEmpty} onClick={() => inputRef.current?.click()}>
            <span className={styles.dropIcon} aria-hidden="true">
              <ImagePlus size={26} />
            </span>
            <strong>Tasarımları buraya sürükle</strong>
            <span>ya da tıklayıp seç · JPG, PNG, WebP · aynı anda istediğin kadar</span>
          </button>
        ) : (
          <>
            <ol className={styles.groups}>
              {groups.map((group, g) => (
                <li key={g} className={styles.group} data-incomplete={group.length < setSize ? "true" : "false"}>
                  <span className={styles.groupNo}>{g + 1}</span>
                  <div className={styles.groupPieces}>
                    {group.map((p) => (
                      <div
                        key={p.url}
                        className={styles.piece}
                        draggable={!uploading}
                        onDragStart={() => (dragIndex.current = p.index)}
                        onDragOver={(e) => dragIndex.current != null && e.preventDefault()}
                        onDrop={(e) => {
                          if (dragIndex.current == null) return;
                          e.preventDefault();
                          e.stopPropagation();
                          move(dragIndex.current, p.index);
                          dragIndex.current = null;
                        }}
                        onDragEnd={() => (dragIndex.current = null)}
                        title="Sırayı değiştirmek için sürükle"
                      >
                        <img src={p.url} alt="" />
                        <button type="button" onClick={() => setFiles((prev) => prev.filter((_, i) => i !== p.index))} aria-label="Görseli kaldır" disabled={uploading}>
                          <X size={12} aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                </li>
              ))}
              <li>
                <button type="button" className={styles.addMore} onClick={() => inputRef.current?.click()} disabled={uploading}>
                  <ImagePlus size={18} aria-hidden="true" />
                  Ekle
                </button>
              </li>
            </ol>
          </>
        )}
      </div>

      {files.length > 0 && (
        <div className={styles.newFoot}>
          <div className={styles.newOptions}>
            <Switch label={<span className="k-row k-row--nowrap"><Maximize2 size={14} aria-hidden="true" /> Upscale (4K)</span>} checked={upscale} onChange={setUpscale} disabled={uploading} />
            <Switch label={<span className="k-row k-row--nowrap"><Film size={14} aria-hidden="true" /> Video üret</span>} checked={video} onChange={setVideo} disabled={uploading} />
          </div>
          <span className="k-spacer" />
          {remainder !== 0 ? (
            <span className={styles.warn}>
              {files.length} görsel {setSize}'li setlere bölünmüyor — {setSize - remainder} görsel daha ekle ya da {remainder} tane çıkar.
            </span>
          ) : (
            <span className="k-muted">
              {files.length} görsel → <strong>{productCount} ürün</strong>
            </span>
          )}
          <Button variant="ghost" onClick={() => setFiles([])} disabled={uploading}>
            Temizle
          </Button>
          <Button variant="primary" size="lg" icon={Upload} onClick={submit} disabled={uploading || remainder !== 0 || !files.length}>
            {uploading ? "Yükleniyor…" : "Yükle ve mockup seç"}
          </Button>
        </div>
      )}
      {uploading && <Progress value={progress} label="Yükleme ilerlemesi" />}
    </div>
  );
}

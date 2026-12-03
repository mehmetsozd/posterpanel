import { useEffect, useState } from "react";
import { Save, Sparkles } from "lucide-react";
import { formatUsage, studioApi, useProductMutation, useShopMeta } from "../../lib/studio.js";
import { useJobs } from "../../lib/queries.js";
import { ProgressBar } from "../ui/Status.jsx";
import { Button } from "../ui/Button.jsx";
import { Field, inputClass } from "../ui/controls.jsx";
import { TagInput } from "./TagInput.jsx";
import styles from "./ContentEditor.module.css";

const pick = (c) => ({ title: c.title, description: c.description, tags: c.tags, altText: c.altText, sectionName: c.sectionName });

export function ContentEditor({ product }) {
  const { data: shopMeta } = useShopMeta();
  const [form, setForm] = useState(() => pick(product.content));
  const [dirty, setDirty] = useState(false);
  const save = useProductMutation((body) => studioApi.saveContent(product.code, body), { successMessage: "İçerik kaydedildi." });
  const generate = useProductMutation(() => studioApi.runStage(product.code, "content"));
  const { data: jobs = [] } = useJobs();
  const stage = product.stages.content;
  const generating = stage.status === "queued" || stage.status === "running";
  const job = generating ? jobs.find((j) => j.id === stage.jobId) : null;
  const ai = stage.meta?.source === "ai" ? stage.meta : null;

  const runAi = () => {
    if (dirty && !window.confirm("Kaydedilmemiş değişikliklerin var. AI yeni içerik yazarsa bunlar kaybolur. Devam edilsin mi?")) return;
    if (!dirty && product.content.title && !window.confirm("Mevcut başlık, açıklama, alt metin ve tag'ler AI'ın yazdıklarıyla değişecek. Devam edilsin mi?")) return;
    setDirty(false);
    generate.mutate();
  };

  // Pull server changes in only while the operator has no unsaved edits.
  useEffect(() => {
    if (!dirty) setForm(pick(product.content));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product.content.updatedAt]);

  const update = (key) => (value) => {
    setForm((f) => ({ ...f, [key]: value }));
    setDirty(true);
  };

  const submit = () => save.mutate(form, { onSuccess: () => setDirty(false) });

  return (
    <div className={styles.editor}>
      {product.aiAvailable && (
        <div className={styles.ai}>
          <div className={styles.aiText}>
            {generating ? (
              <>
                <span>{job?.message || "Sırada…"}</span>
                <ProgressBar value={job?.progress || 0} status={stage.status} label="AI içerik ilerlemesi" />
              </>
            ) : ai ? (
              <span>
                Son AI yazımı: {ai.model} · {formatUsage(ai.usage)}
                {ai.attempts > 1 ? " · 1 düzeltme" : ""}
                {ai.issues?.length ? ` · kontrol et: ${ai.issues.join("; ")}` : ""}
              </span>
            ) : (
              <span>Kurallarına göre görselden başlık, açıklama, alt metin ve 13 tag yazar. Sonra istediğin gibi düzenleyebilirsin.</span>
            )}
          </div>
          <Button icon={Sparkles} onClick={runAi} disabled={generating || generate.isPending}>
            {generating ? "Yazıyor…" : ai || product.content.title ? "AI ile yeniden yaz" : "AI ile yaz"}
          </Button>
        </div>
      )}

      <Field label="Başlık" htmlFor="c-title" counter={{ value: form.title.length, max: 140 }}>
        <input id="c-title" className={inputClass} value={form.title} onChange={(e) => update("title")(e.target.value)} />
      </Field>

      <Field
        label="Açıklama"
        htmlFor="c-desc"
        hint="Sadece bu ürüne özel kısım. Sabit mağaza bloğu (boyutlar, baskı kalitesi, kargo) yayın sırasında bunun altına eklenir."
      >
        <textarea id="c-desc" className={inputClass} rows={10} value={form.description} onChange={(e) => update("description")(e.target.value)} />
      </Field>

      <Field label="Tag'ler" htmlFor="c-tags" counter={{ value: form.tags.length, max: 13 }} hint="Her tag en fazla 20 karakter.">
        <TagInput id="c-tags" value={form.tags} onChange={update("tags")} />
      </Field>

      <div className={styles.twoCol}>
        <Field label="Alt metin" htmlFor="c-alt" counter={{ value: form.altText.length, max: 250 }}>
          <input id="c-alt" className={inputClass} value={form.altText} onChange={(e) => update("altText")(e.target.value)} />
        </Field>
        <Field
          label="Mağaza bölümü"
          htmlFor="c-section"
          hint={shopMeta?.sections?.length ? null : shopMeta?.error || "Bölüm listesi yayın makinesinden gelecek."}
        >
          <input id="c-section" className={inputClass} list="shop-sections" value={form.sectionName} onChange={(e) => update("sectionName")(e.target.value)} />
          <datalist id="shop-sections">
            {(shopMeta?.sections || []).map((s) => <option key={s.id ?? s.name} value={s.name} />)}
          </datalist>
        </Field>
      </div>

      <div className={styles.footer}>
        <span className={dirty ? styles.dirty : styles.saved}>
          {dirty ? "Kaydedilmemiş değişiklik var" : product.content.complete ? "Kaydedildi · eksiksiz" : "Kaydedildi · başlık, açıklama ve tag gerekli"}
        </span>
        <Button variant="primary" icon={Save} onClick={submit} disabled={!dirty || save.isPending}>
          Kaydet
        </Button>
      </div>
    </div>
  );
}

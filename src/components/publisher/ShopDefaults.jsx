import { useEffect, useState } from "react";
import { RefreshCw, Save } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { etsyApi, publisherKeys, useEtsyMutation } from "../../lib/publisher.js";
import { Button } from "../ui/Button.jsx";
import { Field, inputClass } from "../ui/controls.jsx";
import styles from "./ShopDefaults.module.css";

const UNIT = { days: "gün", weeks: "hafta" };

function readinessLabel(r) {
  const kind = r.state === "ready_to_ship" ? "Hazırda" : r.state === "made_to_order" ? "Siparişe özel" : r.state || "Profil";
  const range = r.min != null ? ` · ${r.min}${r.max != null && r.max !== r.min ? `–${r.max}` : ""} ${UNIT[r.unit] || r.unit || ""}` : "";
  return `${kind}${range} (#${r.id})`;
}

function returnLabel(p) {
  if (!p.acceptsReturns && !p.acceptsExchanges) return `İade/değişim yok (#${p.id})`;
  const parts = [p.acceptsReturns && "iade", p.acceptsExchanges && "değişim"].filter(Boolean).join(" + ");
  return `${parts}${p.deadlineDays ? ` · ${p.deadlineDays} gün` : ""} (#${p.id})`;
}

const toForm = (config) => ({
  shippingProfileId: config.shippingProfileId ?? "",
  returnPolicyId: config.returnPolicyId ?? "",
  readinessStateId: config.readinessStateId ?? "",
  defaultSectionId: config.defaultSectionId ?? "",
  taxonomyId: config.taxonomyId ?? 1029
});

export function ShopDefaults({ status, options, loading, error }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState(() => toForm(status.config));
  const [taxonomy, setTaxonomy] = useState(null);
  const save = useEtsyMutation(() => etsyApi.saveConfig(form), { successMessage: "Listing varsayılanları kaydedildi." });

  useEffect(() => setForm(toForm(status.config)), [status.config.savedAt]);

  useEffect(() => {
    let cancelled = false;
    setTaxonomy(null);
    if (!form.taxonomyId) return;
    const t = setTimeout(() => {
      etsyApi.taxonomy(form.taxonomyId).then(
        (d) => !cancelled && setTaxonomy(d),
        (e) => !cancelled && setTaxonomy({ error: e.message })
      );
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [form.taxonomyId]);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  if (error) return <p className={styles.error}>{error.message}</p>;
  if (loading || !options) return <p className={styles.muted}>Mağaza profilleri Etsy'den çekiliyor…</p>;

  return (
    <div className={styles.grid}>
      <Field label="Kargo profili" htmlFor="d-ship" hint={options.shipping.length ? null : "Mağazada kargo profili yok — Etsy'de oluştur."}>
        <select id="d-ship" className={inputClass} value={form.shippingProfileId} onChange={set("shippingProfileId")}>
          <option value="">Seç…</option>
          {options.shipping.map((p) => (
            <option key={p.id} value={p.id}>{p.title}{p.originCountry ? ` · ${p.originCountry}` : ""} (#{p.id})</option>
          ))}
        </select>
      </Field>

      <Field label="İade politikası" htmlFor="d-return">
        <select id="d-return" className={inputClass} value={form.returnPolicyId} onChange={set("returnPolicyId")}>
          <option value="">Seç…</option>
          {options.returns.map((p) => <option key={p.id} value={p.id}>{returnLabel(p)}</option>)}
        </select>
      </Field>

      <Field label="Hazırlık (processing) profili" htmlFor="d-ready" hint="Fiziksel listing'ler için Etsy zorunlu tutuyor.">
        <select id="d-ready" className={inputClass} value={form.readinessStateId} onChange={set("readinessStateId")}>
          <option value="">Seç…</option>
          {options.readiness.map((r) => <option key={r.id} value={r.id}>{readinessLabel(r)}</option>)}
        </select>
      </Field>

      <Field label="Varsayılan bölüm" htmlFor="d-section" hint="Ürünün manifest'inde bölüm yoksa ya da eşleşmezse kullanılır.">
        <select id="d-section" className={inputClass} value={form.defaultSectionId} onChange={set("defaultSectionId")}>
          <option value="">Bölümsüz</option>
          {options.sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </Field>

      <Field
        label="Kategori (taxonomy ID)"
        htmlFor="d-tax"
        hint={
          taxonomy?.error
            ? taxonomy.error
            : taxonomy
              ? `${taxonomy.propertyCount} özellik: ${taxonomy.properties.slice(0, 6).join(", ")}…`
              : "1029 = Wall Hangings (poster-otomasyon ile aynı)"
        }
      >
        <input id="d-tax" className={inputClass} inputMode="numeric" value={form.taxonomyId} onChange={set("taxonomyId")} />
      </Field>

      <div className={styles.actions}>
        <Button icon={RefreshCw} onClick={() => queryClient.invalidateQueries({ queryKey: publisherKeys.options })}>Etsy'den yenile</Button>
        <Button variant="primary" icon={Save} onClick={() => save.mutate()} disabled={save.isPending}>Kaydet</Button>
      </div>
    </div>
  );
}

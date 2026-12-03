import { useEffect, useState } from "react";
import { RotateCcw, Save, Sparkles } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api.js";
import { useAiSettings } from "../../lib/studio.js";
import { useToast } from "../../lib/toast.jsx";
import { Button } from "../ui/Button.jsx";
import { Field, inputClass } from "../ui/controls.jsx";
import { StatusIcon } from "../ui/Status.jsx";
import styles from "./AiSettings.module.css";

const n = (value) => (value || 0).toLocaleString("tr");

export function AiSettings() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data } = useAiSettings();
  const [model, setModel] = useState("");
  const [rules, setRules] = useState("");

  useEffect(() => {
    if (!data) return;
    setModel(data.model);
    setRules(data.rules);
  }, [data]);

  const save = useMutation({
    mutationFn: (body) => api.put("/api/studio/ai", body),
    onSuccess: (next) => {
      queryClient.setQueryData(["ai-settings"], next);
      toast.show("AI ayarları kaydedildi.");
    },
    onError: (e) => toast.error(e.message)
  });

  if (!data) return null;
  const usage = data.usage;

  return (
    <div className={styles.card}>
      <div className={styles.head}>
        <Sparkles size={18} aria-hidden="true" />
        <h3>AI içerik (OpenAI)</h3>
        <StatusIcon status={data.configured ? "ok" : "warn"} showLabel />
      </div>

      {!data.configured && (
        <p className={styles.text}>
          <code>.env</code> dosyasına <code>OPENAI_API_KEY</code> ekleyip paneli yeniden başlat. Anahtar yokken içerik elle yazılır.
        </p>
      )}

      <p className={styles.text}>
        Toplam {n(usage.requests)} istek · {n(usage.inputTokens)} giriş tokenı ({n(usage.cachedTokens)} önbellekten, indirimli) ·{" "}
        {n(usage.outputTokens)} çıkış tokenı
      </p>

      <Field label="Model" htmlFor="ai-model" hint="Ucuz ve görsel okuyabilen bir model yeterli. Değiştirirsen bir üründe deneyip sonucu kontrol et.">
        <div className={styles.row}>
          <input id="ai-model" className={`${inputClass} ${styles.model}`} value={model} onChange={(e) => setModel(e.target.value)} />
          <Button onClick={() => save.mutate({ model })} disabled={!model || model === data.model || save.isPending}>Kaydet</Button>
        </div>
      </Field>

      <Field
        label={`Kurallar${data.customRules ? " (düzenlenmiş)" : " (varsayılan)"}`}
        htmlFor="ai-rules"
        hint="ChatGPT'ye yapıştırdığın kural metni. Çıktı formatı panel tarafından ayrıca ekleniyor; burayı düzenlemen formatı bozmaz."
      >
        <textarea id="ai-rules" className={`${inputClass} ${styles.rules}`} rows={18} value={rules} onChange={(e) => setRules(e.target.value)} spellCheck={false} />
      </Field>

      <div className={styles.actions}>
        {data.customRules && (
          <Button
            variant="ghost"
            icon={RotateCcw}
            onClick={() => window.confirm("Kurallar varsayılan metne dönsün mü?") && save.mutate({ resetRules: true })}
          >
            Varsayılana dön
          </Button>
        )}
        <Button variant="primary" icon={Save} onClick={() => save.mutate({ rules })} disabled={rules === data.rules || save.isPending}>
          Kuralları kaydet
        </Button>
      </div>
    </div>
  );
}

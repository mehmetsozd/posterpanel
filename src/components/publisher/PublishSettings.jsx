import { useEffect, useState } from "react";
import { FileText, Play, Rocket, Timer } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api.js";
import { useAction } from "../../lib/flow.js";
import { timeAgo } from "../../lib/format.js";
import { usePublishOptions } from "../../lib/publisher.js";
import { Button } from "../ui/Button.jsx";
import { Switch } from "../ui/controls.jsx";
import { Callout, Choices } from "../kit.jsx";

// How products reach Etsy: draft vs live, and whether new Drive arrivals are
// published without anyone clicking.
export function PublishSettings() {
  const queryClient = useQueryClient();
  const { data: options } = usePublishOptions();
  const [minutes, setMinutes] = useState("10");
  useEffect(() => {
    if (options) setMinutes(String(options.intervalMinutes));
  }, [options]);
  const onDone = (data) => queryClient.setQueryData(["publish-options"], data);
  const save = useAction((body) => api.put("/api/publish/options", body), { onDone, success: "Yayın ayarı kaydedildi." });
  const runNow = useAction(() => api.post("/api/publish/auto/run"), {
    onDone,
    invalidate: [["catalog"], ["overview"]],
    success: (data) => (data.lastAuto?.error ? null : data.lastAuto?.queued ? `${data.lastAuto.queued} ürün sıraya alındı.` : "Yayınlanacak yeni ürün yok.")
  });
  if (!options) return <p className="k-muted">Yükleniyor…</p>;

  return (
    <div className="k-stack">
      <div className="k-field">
        <span className="k-label">Yayın şekli</span>
        <Choices
          label="Yayın şekli"
          value={options.state}
          onChange={(state) => save.mutate({ state })}
          options={[
            { value: "draft", icon: FileText, label: "Taslak olarak oluştur", hint: "Listing Etsy'de taslak açılır; kontrol edip kendin yayına alırsın. Ücret, yayına aldığında kesilir." },
            { value: "active", icon: Rocket, label: "Doğrudan yayına al", hint: "Listing oluşturulur ve hemen yayına girer. Etsy her listing için yayın ücretini anında keser." }
          ]}
        />
      </div>

      {options.state === "active" && (
        <Callout tone="warn" icon={Rocket}>
          <strong>Doğrudan yayın açık.</strong> Gönderilen her ürün kontrol edilmeden mağazada görünür. Yayına alma adımı başarısız olursa listing taslak olarak kalır ve üründe uyarı gösterilir.
        </Callout>
      )}

      <div className="k-field">
        <span className="k-label">Otomatik yayın</span>
        <Switch label="Drive'a yeni gelen ürünleri kendiliğinden Etsy'ye gönder" checked={options.auto} onChange={(auto) => save.mutate({ auto })} />
        <p className="k-faint">
          Açıkken panel belirlediğin aralıkla Drive'ı okur ve henüz Etsy'de olmayan hazır ürünleri sıraya alır — Mac'teki otomasyonla birlikte, mockup seçiminden sonrası tamamen kendiliğinden ilerler. Bu pencere (panel) açık olduğu sürece çalışır.
        </p>
      </div>

      <div className="k-row">
        <Timer size={15} aria-hidden="true" />
        <label htmlFor="auto-interval" className="k-label">
          Kontrol aralığı (dakika)
        </label>
        <input id="auto-interval" className="k-input" style={{ width: 90 }} type="number" min={2} max={720} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
        <Button onClick={() => save.mutate({ intervalMinutes: Number(minutes) })} disabled={save.isPending || Number(minutes) === options.intervalMinutes}>
          Kaydet
        </Button>
        <span className="k-spacer" />
        <Button icon={Play} onClick={() => runNow.mutate()} disabled={runNow.isPending}>
          {runNow.isPending ? "Drive okunuyor…" : "Şimdi kontrol et ve gönder"}
        </Button>
      </div>

      {options.lastAuto && (
        <p className="k-faint">
          Son kontrol {timeAgo(options.lastAuto.at)}
          {options.lastAuto.error ? ` — yapılamadı: ${options.lastAuto.error}` : ` — ${options.lastAuto.queued} ürün sıraya alındı`}.
        </p>
      )}
    </div>
  );
}

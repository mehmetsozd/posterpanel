import { useEffect, useRef, useState } from "react";
import { ArrowDownToLine, CloudDownload, GitBranch, RefreshCw, TriangleAlert } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api.js";
import { flowKeys, useUpdateCheck } from "../../lib/flow.js";
import { timeAgo } from "../../lib/format.js";
import { useToast } from "../../lib/toast.jsx";
import { Button } from "../ui/Button.jsx";
import { Callout, Card, Chip } from "../kit.jsx";
import styles from "./UpdateCard.module.css";

// Version + update from GitHub. The Mac is where the code changes and is
// pushed from; the Windows machine pulls. Applying an update restarts the
// panel through the launcher (start-windows.bat).
export function UpdateCard({ system }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const publisher = system.mode === "publisher";
  const { data, isFetching, refetch } = useUpdateCheck({ enabled: Boolean(system.build?.repo) });
  const [restarting, setRestarting] = useState(false);
  const startedAt = useRef(system.startedAt);
  const info = data || system.build || {};

  // After asking for a restart: wait for a server with a newer start time.
  useEffect(() => {
    if (!restarting) return;
    const timer = setInterval(async () => {
      try {
        const next = await api.get("/api/system");
        if (next.startedAt !== startedAt.current) window.location.reload();
      } catch {}
    }, 2000);
    return () => clearInterval(timer);
  }, [restarting]);

  const apply = async (force) => {
    if (force && !window.confirm("Bu makinedeki kod GitHub'daki sürümle birebir aynı yapılacak; izlenen dosyalardaki yerel değişiklikler silinir. Ayarlar ve bağlantılar (data klasörü, .env) etkilenmez. Devam edilsin mi?")) return;
    try {
      await api.post("/api/system/update", { force });
      setRestarting(true);
    } catch (error) {
      toast.error(error.message);
    }
  };

  const check = async () => {
    const result = await refetch();
    queryClient.invalidateQueries({ queryKey: flowKeys.update });
    if (result.data?.error) toast.error(result.data.error);
    else if (result.data) toast.show(result.data.behind ? `${result.data.behind} yeni güncelleme var.` : "Sürüm güncel.");
  };

  if (restarting) {
    return (
      <Card title="Güncelleme">
        <Callout tone="accent" icon={RefreshCw}>
          <strong>Panel güncelleniyor ve yeniden başlıyor…</strong> Paket kurulumu ya da derleme gerekiyorsa bir-iki dakika sürebilir; sayfa kendiliğinden yenilenecek.
        </Callout>
      </Card>
    );
  }

  if (!info.repo) {
    return (
      <Card title="Güncelleme">
        <Callout icon={CloudDownload}>
          <strong>Bu klasör bir git deposu değil.</strong> GitHub üzerinden güncelleme için projeyi GitHub'a gönder; Windows makinesinde <code>git clone</code> ile indirip <code>start-windows.bat</code> ile aç. Ayrıntılar README'de.
        </Callout>
      </Card>
    );
  }

  const behind = data?.behind || 0;
  const ahead = data?.ahead || 0;

  return (
    <Card
      title="Güncelleme"
      actions={
        <Button size="sm" icon={RefreshCw} onClick={check} disabled={isFetching}>
          {isFetching ? "Kontrol ediliyor…" : "Kontrol et"}
        </Button>
      }
    >
      <div className="k-stack">
        <dl className="k-facts">
          <div>
            <dt>Çalışan sürüm</dt>
            <dd>
              <span className="k-mono">{info.rev || "—"}</span> {info.subject && <span className="k-muted">· {info.subject}</span>}
            </dd>
          </div>
          <div>
            <dt>Tarih</dt>
            <dd>{info.date ? timeAgo(info.date) : "—"}</dd>
          </div>
          <div>
            <dt>Dal</dt>
            <dd className="k-row">
              <GitBranch size={13} aria-hidden="true" /> {info.branch || "—"}
            </dd>
          </div>
          <div>
            <dt>GitHub adresi</dt>
            <dd className="k-mono">{info.remote || "tanımlı değil (git remote add origin …)"}</dd>
          </div>
        </dl>

        {data?.error && (
          <Callout tone="warn" icon={TriangleAlert}>
            {data.error}
          </Callout>
        )}
        {info.lastUpdate && !info.lastUpdate.ok && (
          <Callout tone="fail" icon={TriangleAlert}>
            <strong>Son açılışta güncelleme uygulanamadı:</strong> {info.lastUpdate.error}
          </Callout>
        )}

        {behind > 0 ? (
          <div className={styles.pending}>
            <div className="k-row">
              <Chip tone="accent">{behind} yeni güncelleme</Chip>
              <span className="k-spacer" />
              {publisher && info.managed && (
                <Button variant="primary" icon={ArrowDownToLine} onClick={() => apply(false)}>
                  Güncelle ve yeniden başlat
                </Button>
              )}
            </div>
            <ol className={styles.commits}>
              {data.commits.map((commit) => (
                <li key={commit.rev}>
                  <span className="k-mono">{commit.rev}</span>
                  <span>{commit.subject}</span>
                  <span className="k-faint">{timeAgo(commit.date)}</span>
                </li>
              ))}
            </ol>
          </div>
        ) : (
          data && !data.error && <p className="k-muted">Bu makine GitHub'daki son sürümde.</p>
        )}

        {publisher ? (
          info.managed ? (
            <div className="k-row">
              <span className="k-faint">Panel her açılışta da GitHub'ı kontrol eder. Güncelleme takılırsa:</span>
              <Button size="sm" variant="danger" onClick={() => apply(true)}>
                Zorla eşitle
              </Button>
            </div>
          ) : (
            <p className="k-faint">Panel başlatıcı ile açılmamış. Otomatik güncelleme için pencereyi kapatıp start-windows.bat ile aç.</p>
          )
        ) : (
          <p className="k-faint">
            Kod bu Mac'te değişir ve buradan GitHub'a gönderilir (<code>git push</code>); Windows paneli oradan çeker.
            {ahead > 0 ? ` Henüz gönderilmemiş ${ahead} commit var.` : ""}
          </p>
        )}
      </div>
    </Card>
  );
}

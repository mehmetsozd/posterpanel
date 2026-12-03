import { useState } from "react";
import { Cloud, ExternalLink, Link2, RefreshCw, Unplug } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api.js";
import { useToast } from "../../lib/toast.jsx";
import { Button } from "../ui/Button.jsx";
import { Field, inputClass } from "../ui/controls.jsx";
import { StatusIcon } from "../ui/Status.jsx";
import styles from "./DriveConnection.module.css";

export function DriveConnection() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data: status } = useQuery({ queryKey: ["drive-status"], queryFn: () => api.get("/api/drive/status") });
  const [folder, setFolder] = useState("");
  const [test, setTest] = useState(null);

  const onResult = (data) => {
    queryClient.setQueryData(["drive-status"], data);
    setTest(data.test || null);
    if (data.test && !data.test.ok) toast.error(data.test.error);
  };
  const saveRoot = useMutation({ mutationFn: () => api.post("/api/drive/root", { folderId: folder }), onSuccess: onResult, onError: (e) => toast.error(e.message) });
  const runTest = useMutation({ mutationFn: () => api.post("/api/drive/test"), onSuccess: onResult, onError: (e) => toast.error(e.message) });
  const disconnect = useMutation({ mutationFn: () => api.post("/api/drive/disconnect"), onSuccess: onResult });

  if (!status) return null;
  const state = status.configured ? "ok" : status.hasClient ? "warn" : "fail";

  return (
    <div className={styles.card}>
      <div className={styles.head}>
        <Cloud size={18} aria-hidden="true" />
        <h3>Google Drive</h3>
        <StatusIcon status={state} showLabel />
      </div>

      {!status.hasClient ? (
        <p className={styles.text}>
          <code>.env</code> dosyasına <code>GOOGLE_CLIENT_ID</code> ve <code>GOOGLE_CLIENT_SECRET</code> ekleyip sunucuyu yeniden başlat.
        </p>
      ) : !status.hasToken ? (
        <div className={styles.block}>
          <p className={styles.text}>
            Google Cloud'da OAuth client'ına şu yönlendirme adresi ekli olmalı: <code>{status.redirectUri}</code>
          </p>
          <Button variant="primary" icon={Link2} onClick={() => (window.location.href = `/api/drive/oauth/start?return=${encodeURIComponent(window.location.origin)}`)}>
            Google hesabını bağla
          </Button>
        </div>
      ) : (
        <div className={styles.block}>
          <p className={styles.text}>
            Hesap: <strong>{status.account?.email || "bağlı"}</strong>
            {test?.root && <> · Kök klasör: <strong>{test.root.name}</strong></>}
          </p>
          <Field
            label="Kök klasör"
            htmlFor="drive-root"
            hint="Yeni mağaza için açtığın Drive klasörünün linkini ya da ID'sini yapıştır. Ürünler bunun altında products/ klasörüne gider."
          >
            <div className={styles.row}>
              <input
                id="drive-root"
                className={inputClass}
                value={folder}
                placeholder={status.rootFolderId || "https://drive.google.com/drive/folders/…"}
                onChange={(e) => setFolder(e.target.value)}
              />
              <Button onClick={() => saveRoot.mutate()} disabled={!folder || saveRoot.isPending}>Kaydet</Button>
            </div>
          </Field>
          <div className={styles.row}>
            <Button size="sm" icon={RefreshCw} onClick={() => runTest.mutate()} disabled={runTest.isPending}>Bağlantıyı test et</Button>
            {status.rootFolderId && (
              <a className={styles.link} href={`https://drive.google.com/drive/folders/${status.rootFolderId}`} target="_blank" rel="noreferrer">
                Klasörü aç <ExternalLink size={12} aria-hidden="true" />
              </a>
            )}
            <span className={styles.spacer} />
            <Button size="sm" variant="ghost" icon={Unplug} onClick={() => disconnect.mutate()}>Bağlantıyı kes</Button>
          </div>
        </div>
      )}
    </div>
  );
}

import { useQuery } from "@tanstack/react-query";
import { Globe } from "lucide-react";
import { useEgress } from "../../lib/publisher.js";
import { StatusIcon } from "../ui/Status.jsx";
import styles from "./EgressCheck.module.css";

// Compares the IP the panel server (Node) leaves from with the IP this
// browser leaves from. Both run on the same Windows machine: if they differ,
// Windows has a configured proxy that the browser uses but Node bypasses — so
// Etsy API calls would come from a different IP than the shop's browser visits.
export function EgressCheck() {
  const { data: server } = useEgress();
  const { data: browser } = useQuery({
    queryKey: ["browser-ip"],
    queryFn: () => fetch("https://api.ipify.org?format=json", { cache: "no-store" }).then((r) => r.json()),
    staleTime: 5 * 60_000,
    retry: 1
  });

  const serverIp = server?.ip;
  const browserIp = browser?.ip;
  const ready = Boolean(serverIp && browserIp);
  const same = ready && serverIp === browserIp;

  return (
    <div className={`${styles.box} ${ready ? (same ? styles.ok : styles.bad) : ""}`}>
      <Globe size={16} aria-hidden="true" className={styles.icon} />
      <div className={styles.body}>
        <div className={styles.ips}>
          <span>Panel (Etsy API): <strong className="mono">{serverIp || (server?.error ? "okunamadı" : "…")}</strong></span>
          <span>Tarayıcı: <strong className="mono">{browserIp || "…"}</strong></span>
        </div>
        <p className={styles.text}>
          {!ready
            ? "IP'ler ölçülüyor…"
            : same
              ? "İkisi aynı. Bu IP, proxy sağlayıcının sana verdiği IP ile aynıysa her şey doğru."
              : "Farklı! Windows'ta tanımlı bir proxy var ve panel onu kullanmıyor. Etsy'ye bağlanmadan önce bunu düzeltmemiz gerekiyor."}
        </p>
      </div>
      {ready && <StatusIcon status={same ? "ok" : "fail"} showLabel />}
    </div>
  );
}

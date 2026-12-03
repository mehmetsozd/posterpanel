import { useState } from "react";
import { Copy, ExternalLink, KeyRound, Link2, RefreshCw, Unplug } from "lucide-react";
import { etsyApi, startEtsyOAuth, useEtsyMutation } from "../../lib/publisher.js";
import { useToast } from "../../lib/toast.jsx";
import { Button } from "../ui/Button.jsx";
import { Field, inputClass } from "../ui/controls.jsx";
import styles from "./ConnectionSteps.module.css";

export function AppCredentials({ status }) {
  const toast = useToast();
  const [editing, setEditing] = useState(!status.app.configured);
  const [keystring, setKeystring] = useState("");
  const [sharedSecret, setSharedSecret] = useState("");
  const save = useEtsyMutation(() => etsyApi.saveApp({ keystring, sharedSecret }), { successMessage: "Etsy uygulama anahtarları kaydedildi." });

  const copy = async () => {
    await navigator.clipboard.writeText(status.redirectUri);
    toast.show("Callback adresi kopyalandı.");
  };

  return (
    <>
      <ol className={styles.howto}>
        <li>
          <a href="https://www.etsy.com/developers/your-apps" target="_blank" rel="noreferrer">
            etsy.com/developers/your-apps <ExternalLink size={12} aria-hidden="true" />
          </a>{" "}
          sayfasında yeni mağazanın uygulamasını aç.
        </li>
        <li>
          Uygulamanın <strong>Callback URLs</strong> alanına şu adresi birebir ekle:
          <span className={styles.copyRow}>
            <code>{status.redirectUri}</code>
            <Button size="sm" variant="ghost" icon={Copy} onClick={copy} aria-label="Kopyala" />
          </span>
        </li>
        <li>Keystring ve Shared secret değerlerini aşağıya yapıştır.</li>
      </ol>

      {editing ? (
        <form
          className={styles.form}
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(undefined, { onSuccess: () => setEditing(false) });
          }}
        >
          <Field label="Keystring (API key)" htmlFor="etsy-key">
            <input id="etsy-key" className={inputClass} value={keystring} onChange={(e) => setKeystring(e.target.value)} autoComplete="off" spellCheck={false} />
          </Field>
          <Field label="Shared secret" htmlFor="etsy-secret">
            <input id="etsy-secret" type="password" className={inputClass} value={sharedSecret} onChange={(e) => setSharedSecret(e.target.value)} autoComplete="off" />
          </Field>
          <div className={styles.actions}>
            {status.app.configured && <Button variant="ghost" onClick={() => setEditing(false)}>Vazgeç</Button>}
            <Button type="submit" variant="primary" icon={KeyRound} disabled={!keystring || !sharedSecret || save.isPending}>
              Kaydet
            </Button>
          </div>
        </form>
      ) : (
        <div className={styles.actions}>
          <span className={styles.muted}>
            Kayıtlı keystring: <code>{status.app.keystring}</code>
          </span>
          <Button size="sm" onClick={() => setEditing(true)}>Değiştir</Button>
        </div>
      )}
    </>
  );
}

export function ConnectShop({ status }) {
  const refresh = useEtsyMutation(() => etsyApi.refreshShop(), { successMessage: "Mağaza bilgisi yenilendi.", invalidateOptions: true });
  const disconnect = useEtsyMutation(() => etsyApi.disconnect(), { successMessage: "Etsy bağlantısı kesildi." });

  if (!status.connected || !status.shop) {
    return (
      <div className={styles.connect}>
        <p className={styles.muted}>
          Etsy'nin onay sayfası açılacak; yeni mağazanın sahibi olan hesapla giriş yapıp izin ver. Mağaza otomatik bulunur.
        </p>
        <Button variant="primary" icon={Link2} onClick={startEtsyOAuth}>
          Etsy mağazasını bağla
        </Button>
      </div>
    );
  }

  const shop = status.shop;
  return (
    <div className={styles.shop}>
      <div className={styles.shopMark} aria-hidden="true">{shop.shopName?.[0] || "?"}</div>
      <div className={styles.shopInfo}>
        <strong>{shop.shopName}</strong>
        <span className={styles.muted}>
          #{shop.shopId}
          {shop.currency && ` · ${shop.currency}`}
          {shop.title && ` · ${shop.title}`}
        </span>
      </div>
      {shop.url && (
        <a className={styles.link} href={shop.url} target="_blank" rel="noreferrer">
          Mağazayı aç <ExternalLink size={12} aria-hidden="true" />
        </a>
      )}
      <Button size="sm" icon={RefreshCw} onClick={() => refresh.mutate()} disabled={refresh.isPending}>Yenile</Button>
      <Button
        size="sm"
        variant="ghost"
        icon={Unplug}
        onClick={() => window.confirm("Etsy bağlantısı kesilsin mi? Yeniden bağlanana kadar yayın yapılamaz.") && disconnect.mutate()}
      >
        Bağlantıyı kes
      </Button>
    </div>
  );
}

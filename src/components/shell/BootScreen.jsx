import { Button } from "../ui/Button.jsx";
import styles from "./BootScreen.module.css";

export function BootScreen({ error, onRetry }) {
  return (
    <div className={styles.boot} role="status">
      {error ? (
        <>
          <h1>Sunucuya ulaşılamıyor</h1>
          <p>
            API çalışmıyor olabilir. Terminalde <code>npm run dev</code> (geliştirme) ya da <code>npm start</code>{" "}
            çalıştığından emin ol.
          </p>
          <Button variant="primary" onClick={() => onRetry()}>
            Tekrar dene
          </Button>
        </>
      ) : (
        <p className={styles.loading}>Panel açılıyor…</p>
      )}
    </div>
  );
}

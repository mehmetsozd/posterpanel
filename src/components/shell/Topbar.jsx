import { Link } from "react-router-dom";
import { Search, Wand2 } from "lucide-react";
import { MOD_KEY } from "../../lib/format.js";
import styles from "./Topbar.module.css";

export function Topbar({ system, current, onOpenPalette }) {
  return (
    <header className={styles.topbar}>
      <div className={styles.title}>
        <span className={styles.crumb}>{current.label}</span>
        <span className={styles.hint}>{current.hint}</span>
      </div>

      <div className={styles.right}>
        <button type="button" className={styles.palette} onClick={onOpenPalette}>
          <Search size={14} aria-hidden="true" />
          <span>Git ya da komut çalıştır</span>
          <kbd>{MOD_KEY}K</kbd>
        </button>
        {system.mode === "studio" && (
          <Link to="/otomasyon?yeni=1" className={styles.cta}>
            <Wand2 size={15} aria-hidden="true" />
            Yeni otomasyon
          </Link>
        )}
      </div>
    </header>
  );
}

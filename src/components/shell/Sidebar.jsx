import { NavLink } from "react-router-dom";
import { ArrowUpCircle, Frame, Moon, PanelLeftClose, PanelLeftOpen, Radio, ShieldAlert, ShieldCheck, Send, Sun } from "lucide-react";
import { APP_NAME, MODE_META, NAV } from "../../nav.js";
import { useLive } from "../../lib/liveEvents.jsx";
import { useOverview, useUpdateCheck } from "../../lib/flow.js";
import { useTheme } from "../../lib/theme.js";
import styles from "./Sidebar.module.css";

// Numbers shown next to nav items, read from the overview both modes expose.
function badges(mode, overview) {
  if (!overview) return {};
  if (mode === "publisher") return { ready: overview.counts?.ready };
  return { setup: overview.states?.setup, active: overview.counts?.active, remixReady: overview.remix?.ready };
}

export function Sidebar({ system, collapsed, onToggle }) {
  const meta = MODE_META[system.mode];
  const { connected } = useLive();
  const { theme, toggle } = useTheme();
  const { data: overview } = useOverview(system.mode);
  // Only the machine that follows GitHub (the publisher) nags about updates.
  const update = useUpdateCheck({ enabled: system.mode === "publisher" && Boolean(system.build?.repo) });
  const counts = badges(system.mode, overview);
  const behind = update.data?.behind || 0;
  const shieldOk = system.shield?.installed && system.shield?.selfTest?.ok;

  return (
    <nav className={styles.sidebar} aria-label="Ana menü" data-collapsed={collapsed ? "true" : "false"}>
      <div className={styles.brand}>
        <span className={styles.mark} aria-hidden="true">
          <Frame size={18} strokeWidth={2.2} />
        </span>
        <span className={styles.brandText}>
          <strong>{APP_NAME}</strong>
          <span>
            {meta.name} · {meta.machine}
          </span>
        </span>
      </div>

      <ul className={styles.list}>
        {NAV[system.mode].map((item, index) => {
          if (item.group) {
            return (
              <li key={`g-${index}`} className={styles.group} aria-hidden={collapsed}>
                <span>{item.group}</span>
              </li>
            );
          }
          const Icon = item.icon;
          const count = counts[item.badge];
          return (
            <li key={item.to}>
              <NavLink to={item.to} className={({ isActive }) => `${styles.item} ${isActive ? styles.active : ""}`} title={collapsed ? item.label : item.hint}>
                <Icon size={18} strokeWidth={1.9} aria-hidden="true" />
                <span className={styles.label}>{item.label}</span>
                {count > 0 && <span className={styles.count}>{count}</span>}
              </NavLink>
            </li>
          );
        })}
      </ul>

      <div className={styles.foot}>
        {behind > 0 && (
          <NavLink to="/sistem" className={styles.update} title={`${behind} yeni güncelleme var`}>
            <ArrowUpCircle size={16} aria-hidden="true" />
            <span className={styles.label}>{behind} güncelleme var</span>
          </NavLink>
        )}
        <div className={styles.status}>
          <span className={styles.statusRow} data-state={connected ? "ok" : "fail"} title={connected ? "Sunucuyla canlı bağlantı açık" : "Sunucu bağlantısı koptu"}>
            <Radio size={14} aria-hidden="true" />
            <span className={styles.label}>{connected ? "Canlı" : "Bağlantı yok"}</span>
          </span>
          {system.mode === "studio" ? (
            <span className={styles.statusRow} data-state={shieldOk ? "ok" : "fail"} title={shieldOk ? "Bu makineden Etsy'ye hiçbir bağlantı açılamaz." : "Etsy kalkanı doğrulanamadı!"}>
              {shieldOk ? <ShieldCheck size={14} aria-hidden="true" /> : <ShieldAlert size={14} aria-hidden="true" />}
              <span className={styles.label}>{shieldOk ? "Etsy kalkanı aktif" : "Kalkan sorunu"}</span>
            </span>
          ) : (
            <span className={styles.statusRow} title="Bu makine Etsy ile konuşan tek makine.">
              <Send size={14} aria-hidden="true" />
              <span className={styles.label}>Etsy çıkış noktası</span>
            </span>
          )}
        </div>
        <div className={styles.tools}>
          <button type="button" className={styles.tool} onClick={toggle} title={theme === "dark" ? "Açık temaya geç" : "Koyu temaya geç"} aria-label="Temayı değiştir">
            {theme === "dark" ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
          </button>
          <button type="button" className={styles.tool} onClick={onToggle} title={collapsed ? "Menüyü genişlet" : "Menüyü daralt"} aria-label="Menüyü daralt ya da genişlet" aria-expanded={!collapsed}>
            {collapsed ? <PanelLeftOpen size={16} aria-hidden="true" /> : <PanelLeftClose size={16} aria-hidden="true" />}
          </button>
        </div>
      </div>
    </nav>
  );
}

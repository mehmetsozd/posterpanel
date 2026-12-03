import { useEffect, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { navItems } from "../../nav.js";
import { usePersistentFlag } from "../../lib/theme.js";
import { Sidebar } from "./Sidebar.jsx";
import { Topbar } from "./Topbar.jsx";
import { JobDock } from "./JobDock.jsx";
import { CommandPalette } from "./CommandPalette.jsx";
import styles from "./Shell.module.css";

export function Shell({ system }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [dockOpen, setDockOpen] = useState(false);
  const [collapsed, setCollapsed] = usePersistentFlag("panel.sidebarCollapsed", false);
  const items = navItems(system.mode);
  const current = items.find((item) => location.pathname.startsWith(item.to)) || items[0];

  useEffect(() => {
    const onKey = (event) => {
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      } else if (mod && event.key === "j") {
        event.preventDefault();
        setDockOpen((open) => !open);
      } else if (mod && event.key === "b") {
        event.preventDefault();
        setCollapsed((value) => !value);
      } else if (mod && /^[1-9]$/.test(event.key)) {
        const target = items[Number(event.key) - 1];
        if (target) {
          event.preventDefault();
          navigate(target.to);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [items, navigate, setCollapsed]);

  // A new page starts at the top, not where the previous one was scrolled to.
  useEffect(() => {
    document.getElementById("content")?.scrollTo({ top: 0 });
  }, [location.pathname]);

  return (
    <div className={styles.shell} data-collapsed={collapsed ? "true" : "false"}>
      <Sidebar system={system} collapsed={collapsed} onToggle={() => setCollapsed((value) => !value)} />
      <div className={styles.main}>
        <Topbar system={system} current={current} onOpenPalette={() => setPaletteOpen(true)} />
        <main className={styles.content} id="content">
          <Outlet />
        </main>
        <JobDock open={dockOpen} onToggle={() => setDockOpen((open) => !open)} />
      </div>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} nav={items} onToggleDock={() => setDockOpen((open) => !open)} />
    </div>
  );
}

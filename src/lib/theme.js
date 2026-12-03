import { useCallback, useEffect, useState } from "react";

const KEY = "panel.theme";

function stored() {
  try {
    const value = localStorage.getItem(KEY);
    return value === "light" || value === "dark" ? value : null;
  } catch {
    return null;
  }
}

// Dark by default (artwork reads best on a dark wall); the choice is kept per
// browser. Applied before React renders (see main.jsx) to avoid a flash.
export function applyStoredTheme() {
  document.documentElement.dataset.theme = stored() || "dark";
}

export function useTheme() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme || "dark");
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(KEY, theme);
    } catch {}
  }, [theme]);
  const toggle = useCallback(() => setTheme((t) => (t === "dark" ? "light" : "dark")), []);
  return { theme, toggle };
}

export function usePersistentFlag(key, fallback = false) {
  const [value, setValue] = useState(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw == null ? fallback : raw === "1";
    } catch {
      return fallback;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, value ? "1" : "0");
    } catch {}
  }, [key, value]);
  return [value, setValue];
}

import { useMemo, useState } from "react";
import { Star } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { studioApi, useLibrary } from "../../lib/studio.js";
import { useToast } from "../../lib/toast.jsx";
import { Segmented, Switch, inputClass } from "../../components/ui/controls.jsx";
import page from "../../components/ui/Page.module.css";
import styles from "./LibraryPage.module.css";

const ORIENTATIONS = [
  { value: "vertical", label: "Dikey" },
  { value: "horizontal", label: "Yatay" },
  { value: "square", label: "Kare" }
];
const SET_SIZES = [1, 2, 3, 6];

// Curates which of the shared PSD mockups this shop uses. Disabled mockups are
// never offered in the picker or random pick — a way to keep this shop's scenes
// distinct from the main shop's.
export function LibraryPage() {
  const [orientation, setOrientation] = useState("vertical");
  const [setSize, setSetSize] = useState(1);
  const [query, setQuery] = useState("");
  const [onlyEnabled, setOnlyEnabled] = useState(false);
  const filters = { orientation, setSize: String(setSize) };
  const { data, isLoading } = useLibrary(filters);
  const queryClient = useQueryClient();
  const toast = useToast();

  const summary = data?.summary || [];
  const countFor = (o, s) => summary.find((g) => g.orientation === o && g.setSize === s);
  const current = countFor(orientation, setSize);

  const visible = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("tr");
    return (data?.mockups || []).filter((m) => (!onlyEnabled || m.enabled) && (!q || m.name.toLocaleLowerCase("tr").includes(q)));
  }, [data, query, onlyEnabled]);

  const update = async (mockup, body) => {
    try {
      const { mockup: next } = await studioApi.libraryPref(mockup.id, body);
      queryClient.setQueryData(["library", filters], (old) =>
        old ? { ...old, mockups: old.mockups.map((m) => (m.id === next.id ? next : m)) } : old
      );
      queryClient.invalidateQueries({ queryKey: ["library"], refetchType: "none" });
    } catch (e) {
      toast.error(e.message);
    }
  };

  return (
    <div className={page.page}>
      <div className={styles.toolbar}>
        <Segmented label="Yön" value={orientation} onChange={setOrientation} options={ORIENTATIONS} />
        <Segmented
          label="Set boyutu"
          value={setSize}
          onChange={setSetSize}
          options={SET_SIZES.map((s) => ({ value: s, label: s === 1 ? "Tekli" : `${s}'li`, count: countFor(orientation, s)?.total ?? 0 }))}
        />
        <input className={`${inputClass} ${styles.search}`} placeholder="İsimle ara…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Mockup ara" />
        <Switch label="Sadece etkin" checked={onlyEnabled} onChange={setOnlyEnabled} />
      </div>

      <p className={page.lead}>
        {current ? `${current.enabled}/${current.total} mockup bu mağazada etkin.` : "Bu kombinasyonda mockup yok."} Kapattığın mockup'lar
        seçicide ve rastgele seçimde çıkmaz; yıldızlılar rastgele seçimde önce gelir. poster-otomasyon'daki dosyalara dokunulmaz.
      </p>

      {isLoading ? (
        <p className={styles.muted}>Yükleniyor…</p>
      ) : (
        <ul className={styles.grid}>
          {visible.map((m) => (
            <li key={m.id} className={`${styles.card} ${m.enabled ? "" : styles.disabled}`}>
              <img src={m.thumbUrl} alt="" loading="lazy" />
              <div className={styles.meta}>
                <label className={styles.enable}>
                  <input type="checkbox" checked={m.enabled} onChange={(e) => update(m, { enabled: e.target.checked })} />
                  <span className={styles.name} title={m.name}>{m.name}</span>
                </label>
                <button
                  type="button"
                  className={`${styles.star} ${m.favorite ? styles.starOn : ""}`}
                  onClick={() => update(m, { favorite: !m.favorite })}
                  aria-pressed={m.favorite}
                  aria-label={`${m.name} favori`}
                >
                  <Star size={14} aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

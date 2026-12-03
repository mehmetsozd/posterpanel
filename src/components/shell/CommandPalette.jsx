import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Search, Stethoscope, TerminalSquare } from "lucide-react";
import { useRunDiagnostics } from "../../lib/queries.js";
import styles from "./CommandPalette.module.css";

export function CommandPalette({ open, onClose, nav, onToggleDock }) {
  const dialogRef = useRef(null);
  const inputRef = useRef(null);
  const navigate = useNavigate();
  const diagnostics = useRunDiagnostics();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  const commands = useMemo(
    () => [
      ...nav.map((item) => ({
        id: `go:${item.to}`,
        label: item.label,
        hint: "Git",
        icon: item.icon,
        run: () => navigate(item.to)
      })),
      { id: "diagnostics", label: "Sistem teşhisi çalıştır", hint: "Eylem", icon: Stethoscope, run: () => diagnostics.mutate() },
      { id: "dock", label: "İş konsolunu aç/kapat", hint: "Görünüm", icon: TerminalSquare, run: onToggleDock }
    ],
    [nav, navigate, diagnostics, onToggleDock]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("tr");
    return q ? commands.filter((c) => c.label.toLocaleLowerCase("tr").includes(q)) : commands;
  }, [commands, query]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setQuery("");
      setActive(0);
      dialog.showModal();
      inputRef.current?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => setActive(0), [query]);

  const runCommand = (command) => {
    onClose();
    command.run();
  };

  const onKeyDown = (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((i) => Math.min(i + 1, filtered.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (event.key === "Enter" && filtered[active]) {
      event.preventDefault();
      runCommand(filtered[active]);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      onClose={onClose}
      onClick={(event) => event.target === dialogRef.current && onClose()}
      aria-label="Komut paleti"
    >
      <div className={styles.searchRow}>
        <Search size={16} aria-hidden="true" />
        <input
          ref={inputRef}
          className={styles.input}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Bir komut ya da sayfa ara…"
          aria-label="Komut ara"
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={filtered[active] ? `cmd-${filtered[active].id}` : undefined}
        />
      </div>
      <ul className={styles.list} id="palette-list" role="listbox">
        {filtered.length === 0 && <li className={styles.empty}>Eşleşen komut yok.</li>}
        {filtered.map((command, index) => {
          const Icon = command.icon;
          return (
            <li
              key={command.id}
              id={`cmd-${command.id}`}
              role="option"
              aria-selected={index === active}
              className={`${styles.item} ${index === active ? styles.active : ""}`}
              onMouseEnter={() => setActive(index)}
              onClick={() => runCommand(command)}
            >
              <Icon size={16} aria-hidden="true" />
              <span className={styles.label}>{command.label}</span>
              <span className={styles.hint}>{command.hint}</span>
            </li>
          );
        })}
      </ul>
    </dialog>
  );
}

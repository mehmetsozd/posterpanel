import { useState } from "react";
import { X } from "lucide-react";
import styles from "./TagInput.module.css";

const MAX_TAGS = 13;
const MAX_LEN = 20;
const DISALLOWED = /[^\p{L}\p{Nd}\s\-'™©®]/gu;

// Chips + free input. Enter or comma commits; pasting a comma list adds many.
export function TagInput({ id, value, onChange }) {
  const [draft, setDraft] = useState("");

  const commit = (text) => {
    const incoming = text.split(",").map((t) => t.replace(DISALLOWED, "").replace(/\s+/g, " ").trim()).filter(Boolean);
    if (!incoming.length) return;
    const next = [...value];
    for (const tag of incoming) {
      if (next.length >= MAX_TAGS) break;
      if (!next.some((t) => t.toLowerCase() === tag.toLowerCase())) next.push(tag);
    }
    onChange(next);
    setDraft("");
  };

  return (
    <div className={styles.box}>
      {value.map((tag) => (
        <span key={tag} className={`${styles.chip} ${tag.length > MAX_LEN ? styles.over : ""}`}>
          {tag}
          <span className={styles.len}>{tag.length}</span>
          <button type="button" onClick={() => onChange(value.filter((t) => t !== tag))} aria-label={`${tag} etiketini sil`}>
            <X size={11} aria-hidden="true" />
          </button>
        </span>
      ))}
      {value.length < MAX_TAGS && (
        <input
          id={id}
          className={styles.input}
          value={draft}
          placeholder={value.length ? "" : "Tag yaz, Enter ile ekle"}
          onChange={(e) => (e.target.value.includes(",") ? commit(e.target.value) : setDraft(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit(draft);
            } else if (e.key === "Backspace" && !draft && value.length) {
              onChange(value.slice(0, -1));
            }
          }}
          onBlur={() => draft && commit(draft)}
          maxLength={40}
        />
      )}
    </div>
  );
}

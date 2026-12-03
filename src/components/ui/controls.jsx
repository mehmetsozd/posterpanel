import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import styles from "./controls.module.css";

export function Badge({ children, tone = "neutral", title }) {
  return (
    <span className={`${styles.badge} ${styles[`badge_${tone}`]}`} title={title}>
      {children}
    </span>
  );
}

export function Segmented({ value, onChange, options, label, size = "md" }) {
  return (
    <div className={`${styles.segmented} ${styles[`seg_${size}`]}`} role="radiogroup" aria-label={label}>
      {options.map((opt) => (
        <button
          key={String(opt.value)}
          type="button"
          role="radio"
          aria-checked={value === opt.value}
          className={value === opt.value ? styles.segActive : undefined}
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
          {opt.count != null && <span className={styles.segCount}>{opt.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, label, disabled }) {
  return (
    <label className={`${styles.switch} ${disabled ? styles.switchDisabled : ""}`}>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className={styles.track} aria-hidden="true">
        <span className={styles.knob} />
      </span>
      <span>{label}</span>
    </label>
  );
}

export function Modal({ open, onClose, title, children, footer, wide = false }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={`${styles.modal} ${wide ? styles.modalWide : ""}`}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      aria-label={title}
    >
      {open && (
        <div className={styles.modalInner}>
          <header className={styles.modalHeader}>
            <h2>{title}</h2>
            <button type="button" className={styles.iconButton} onClick={onClose} aria-label="Kapat">
              <X size={16} aria-hidden="true" />
            </button>
          </header>
          <div className={styles.modalBody}>{children}</div>
          {footer && <footer className={styles.modalFooter}>{footer}</footer>}
        </div>
      )}
    </dialog>
  );
}

export function Field({ label, hint, counter, children, htmlFor }) {
  return (
    <div className={styles.field}>
      <div className={styles.fieldTop}>
        <label htmlFor={htmlFor}>{label}</label>
        {counter && (
          <span className={`${styles.counter} ${counter.value > counter.max ? styles.counterOver : ""}`}>
            {counter.value}/{counter.max}
          </span>
        )}
      </div>
      {children}
      {hint && <p className={styles.hint}>{hint}</p>}
    </div>
  );
}

export const inputClass = styles.input;

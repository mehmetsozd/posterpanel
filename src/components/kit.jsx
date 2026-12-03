// Small presentational building blocks shared by every page. Styling is in
// styles/kit.css (the "k-" classes).
import { Check, Search } from "lucide-react";
import { PIPELINE, STAGE_META } from "../lib/studio.js";

export function Page({ children, className = "" }) {
  return <div className={`k-page ${className}`}>{children}</div>;
}

export function PageHead({ title, sub, children }) {
  return (
    <header className="k-head">
      <div>
        <h1>{title}</h1>
        {sub && <p className="k-sub">{sub}</p>}
      </div>
      {children && <div className="k-row">{children}</div>}
    </header>
  );
}

export function Card({ title, actions, children, pad = true, className = "", ...rest }) {
  return (
    <section className={`k-card ${className}`} {...rest}>
      {title && (
        <header className="k-card-head">
          <h2>{title}</h2>
          {actions && <div className="k-row">{actions}</div>}
        </header>
      )}
      {pad ? <div className="k-card-body">{children}</div> : children}
    </section>
  );
}

export function Stat({ label, value, hint, icon: Icon, tone, to, as: As }) {
  const Tag = As || "div";
  return (
    <Tag className="k-stat" data-tone={tone} {...(to ? { to } : {})}>
      <span className="k-stat-label">{label}</span>
      <span className="k-stat-value">{value}</span>
      {hint && <span className="k-stat-hint">{hint}</span>}
      {Icon && (
        <span className="k-stat-icon" aria-hidden="true">
          <Icon size={16} />
        </span>
      )}
    </Tag>
  );
}

export function Tabs({ value, onChange, options, label }) {
  return (
    <div className="k-tabs" role="tablist" aria-label={label}>
      {options.map((opt) => {
        const Icon = opt.icon;
        return (
          <button key={opt.value} type="button" role="tab" className="k-tab" aria-selected={value === opt.value} onClick={() => onChange(opt.value)}>
            {Icon && <Icon size={14} aria-hidden="true" />}
            {opt.label}
            {opt.count != null && <span className="k-tab-count">{opt.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function Chip({ tone, icon: Icon, children, title }) {
  return (
    <span className="k-chip" data-tone={tone} title={title}>
      {Icon && <Icon size={12} aria-hidden="true" />}
      {children}
    </span>
  );
}

export function SearchInput({ value, onChange, placeholder = "Ara…", label = "Ara" }) {
  return (
    <label className="k-search">
      <Search size={15} aria-hidden="true" />
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={label} />
    </label>
  );
}

export function Empty({ icon: Icon, title, children, action }) {
  return (
    <div className="k-empty">
      {Icon && (
        <span className="k-empty-icon" aria-hidden="true">
          <Icon size={24} />
        </span>
      )}
      {title && <h3>{title}</h3>}
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function Callout({ tone, icon: Icon, children, action }) {
  return (
    <div className="k-callout" data-tone={tone} role={tone === "fail" ? "alert" : undefined}>
      {Icon && <Icon size={16} aria-hidden="true" />}
      <div style={{ flex: 1, minWidth: 0 }}>{children}</div>
      {action}
    </div>
  );
}

export function IconButton({ icon: Icon, label, size = 16, on, ...props }) {
  return (
    <button type="button" className="k-iconbtn" aria-label={label} title={label} data-on={on ? "true" : undefined} {...props}>
      <Icon size={size} aria-hidden="true" fill={on ? "currentColor" : "none"} />
    </button>
  );
}

export function Progress({ value, tone, label }) {
  const pct = Math.round(Math.min(Math.max(value || 0, 0), 1) * 100);
  return (
    <div className="k-progress" data-tone={tone} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={label}>
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}

const STATUS_TEXT = { pending: "bekliyor", queued: "sırada", running: "çalışıyor", done: "tamam", failed: "hata", skipped: "atlandı" };

// One thin segment per pipeline stage; the text version is in the title and
// for screen readers, so status never depends on colour alone.
export function Pipeline({ stages }) {
  const text = PIPELINE.map((stage) => `${STAGE_META[stage].label}: ${STATUS_TEXT[stages[stage]?.status || "pending"]}`).join(" · ");
  return (
    <ol className="k-pipeline" title={text} aria-label={text}>
      {PIPELINE.map((stage) => (
        <li key={stage} data-status={stages[stage]?.status || "pending"} />
      ))}
    </ol>
  );
}

// A product's artwork: one image, or the pieces of a set side by side.
export function Artwork({ pieces, orientation, alt = "" }) {
  return (
    <div className="k-pieces" data-orientation={orientation}>
      {pieces.map((url, i) => (
        <img key={i} src={url} alt={i === 0 ? alt : ""} loading="lazy" />
      ))}
    </div>
  );
}

export function SelectDot({ checked, onChange, label }) {
  return (
    <span
      role="checkbox"
      tabIndex={0}
      aria-checked={checked}
      aria-label={label}
      className="k-check"
      data-checked={checked ? "true" : "false"}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onChange(!checked);
      }}
      onKeyDown={(e) => {
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          e.stopPropagation();
          onChange(!checked);
        }
      }}
    >
      <Check size={14} strokeWidth={3} aria-hidden="true" />
    </span>
  );
}

export function Choices({ value, onChange, options, label }) {
  return (
    <div className="k-choices" role="radiogroup" aria-label={label}>
      {options.map((opt) => {
        const Icon = opt.icon;
        return (
          <button key={String(opt.value)} type="button" role="radio" className="k-choice" aria-checked={value === opt.value} onClick={() => onChange(opt.value)} disabled={opt.disabled}>
            <strong>
              {Icon && <Icon size={15} aria-hidden="true" />}
              {opt.label}
            </strong>
            {opt.hint && <span>{opt.hint}</span>}
          </button>
        );
      })}
    </div>
  );
}

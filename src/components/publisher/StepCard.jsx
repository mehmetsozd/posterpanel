import { StatusIcon } from "../ui/Status.jsx";
import styles from "./StepCard.module.css";

// A numbered setup step. `state`: done | current | locked.
export function StepCard({ number, title, state, summary, children }) {
  return (
    <section className={`${styles.card} ${styles[state]}`} aria-labelledby={`step-${number}`}>
      <header className={styles.header}>
        <span className={styles.number} aria-hidden="true">
          {state === "done" ? <StatusIcon status="ok" size={16} /> : number}
        </span>
        <h2 id={`step-${number}`}>{title}</h2>
        {summary && <span className={styles.summary}>{summary}</span>}
      </header>
      {state !== "locked" && <div className={styles.body}>{children}</div>}
    </section>
  );
}

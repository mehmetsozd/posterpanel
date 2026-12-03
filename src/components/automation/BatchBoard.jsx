import { Link } from "react-router-dom";
import { CircleCheck, LayoutGrid, RotateCcw, Sparkles, Star } from "lucide-react";
import { useJobs } from "../../lib/queries.js";
import { ORIENTATION_LABELS, SET_LABELS, STAGE_META, STATE_META, studioApi, useProductMutation } from "../../lib/studio.js";
import { Button } from "../ui/Button.jsx";
import { Artwork, Chip, Pipeline, Progress } from "../kit.jsx";
import styles from "./automation.module.css";

// Step 3 of an automation: every product of the batch with its pipeline, live.
export function BatchBoard({ products, onPick }) {
  return (
    <ul className={styles.board}>
      {products.map((product) => (
        <li key={product.code}>
          <BoardCard product={product} onPick={() => onPick(product.code)} />
        </li>
      ))}
    </ul>
  );
}

function BoardCard({ product, onPick }) {
  const state = product.state;
  const meta = STATE_META[state] || STATE_META.waiting;
  return (
    <article className={styles.boardCard} data-state={state}>
      <Link to={`/urunler/${product.code}`} className={styles.boardArt} aria-label={`${product.code} detayını aç`}>
        <Artwork pieces={product.artworks.map((a) => a.thumbUrl)} orientation={product.orientation} />
        <span className={styles.boardBadges}>
          {product.bestSeller && <Chip tone="overlay" icon={Star}>Best</Chip>}
          {product.origin?.type === "remix" && <Chip tone="overlay" icon={Sparkles}>Remix</Chip>}
        </span>
      </Link>
      <div className={styles.boardBody}>
        <div className="k-row k-row--nowrap">
          <Link to={`/urunler/${product.code}`} className={`k-mono ${styles.boardCode}`}>
            {product.code}
          </Link>
          <span className="k-spacer" />
          <Chip tone={meta.tone}>{meta.label}</Chip>
        </div>
        <p className={styles.boardTitle} title={product.content.title}>
          {product.content.title || `${SET_LABELS[product.setSize]} · ${ORIENTATION_LABELS[product.orientation]} · ${product.mockups.length} mockup`}
        </p>
        <Pipeline stages={product.stages} />
        <BoardStatus product={product} onPick={onPick} />
      </div>
    </article>
  );
}

function BoardStatus({ product, onPick }) {
  const { data: jobs = [] } = useJobs();
  const run = useProductMutation(({ stage }) => studioApi.runStage(product.code, stage));
  const next = product.next;
  const label = next.stage ? STAGE_META[next.stage].label : "";

  if (product.state === "sent") {
    return (
      <p className={styles.boardNote} data-tone="ok">
        <CircleCheck size={14} aria-hidden="true" />
        {product.publish ? (product.publish.state === "active" ? "Etsy'de yayında" : "Etsy'de taslak") : "Drive'da — yayın makinesini bekliyor"}
      </p>
    );
  }
  if (product.state === "setup") {
    return (
      <Button size="sm" icon={LayoutGrid} onClick={onPick}>
        {product.mockups.length ? "Video stili seç" : "Mockup seç"}
      </Button>
    );
  }
  if (product.state === "failed") {
    const stage = Object.keys(product.stages).find((s) => product.stages[s].status === "failed");
    return (
      <div className={styles.boardFail}>
        <p className={styles.boardNote} data-tone="fail" title={product.stages[stage]?.error}>
          {STAGE_META[stage]?.label}: {product.stages[stage]?.error}
        </p>
        {stage !== "content" && (
          <Button size="sm" icon={RotateCcw} onClick={() => run.mutate({ stage })} disabled={run.isPending}>
            Tekrar dene
          </Button>
        )}
      </div>
    );
  }
  if (next.state === "running" || next.state === "queued") {
    const job = jobs.find((j) => j.id === product.stages[next.stage]?.jobId);
    return (
      <div className={styles.boardRun}>
        <p className={styles.boardNote}>
          {label} · {next.state === "queued" ? "sırada" : job?.message || "çalışıyor"}
        </p>
        {next.state === "running" && <Progress value={job?.progress || 0} label={`${label} ilerlemesi`} />}
      </div>
    );
  }
  if (product.state === "waiting") return <p className={styles.boardNote}>Hazır — otomasyon başlatılınca işlenecek.</p>;
  return <p className={styles.boardNote}>{label ? `Sıradaki: ${label}` : ""}</p>;
}

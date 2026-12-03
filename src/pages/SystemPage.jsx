import { Stethoscope } from "lucide-react";
import { useJobs, useRunDiagnostics, useSystem } from "../lib/queries.js";
import { timeAgo } from "../lib/format.js";
import { MODE_META } from "../nav.js";
import { Button } from "../components/ui/Button.jsx";
import { ProgressBar, StatusIcon } from "../components/ui/Status.jsx";
import { DriveConnection } from "../components/system/DriveConnection.jsx";
import { AiSettings } from "../components/system/AiSettings.jsx";
import { UpdateCard } from "../components/system/UpdateCard.jsx";
import page from "../components/ui/Page.module.css";
import styles from "./SystemPage.module.css";

export function SystemPage() {
  const { data: system } = useSystem();
  const { data: jobs = [] } = useJobs();
  const run = useRunDiagnostics();
  const activeJob = jobs.find(
    (j) => j.kind === "system.diagnostics" && (j.status === "queued" || j.status === "running")
  );
  const diagnostics = system?.diagnostics;
  const groups = groupBy(diagnostics?.checks || [], (c) => c.group);
  const busy = Boolean(activeJob) || run.isPending;

  return (
    <div className={page.page}>
      <section className={page.section}>
        <div className={page.sectionHeader}>
          <div>
            <h2>Teşhis</h2>
            <p className={styles.meta}>
              {diagnostics ? `Son çalıştırma ${timeAgo(diagnostics.at)}` : "Henüz çalıştırılmadı."}
            </p>
          </div>
          <Button variant="primary" icon={Stethoscope} onClick={() => run.mutate()} disabled={busy}>
            {busy ? "Çalışıyor…" : "Teşhisi çalıştır"}
          </Button>
        </div>

        {activeJob && <ProgressBar value={activeJob.progress} label="Teşhis ilerlemesi" />}
        {run.error && <p className={styles.error}>{run.error.message}</p>}

        {diagnostics ? (
          <div className={styles.groups}>
            {Object.entries(groups).map(([group, checks]) => (
              <div key={group} className={page.panel}>
                <h3 className={styles.groupTitle}>{group}</h3>
                <ul className={styles.checks}>
                  {checks.map((check) => (
                    <li key={check.id} className={styles.check}>
                      <StatusIcon status={check.status} />
                      <span className={styles.checkLabel}>{check.label}</span>
                      <span className={`${styles.checkDetail} ${check.status === "fail" ? styles.error : ""}`}>
                        {check.detail}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ) : (
          <div className={page.placeholder}>
            <p>Bağlantıları, güvenlik kontrollerini ve bu makinenin hazır olup olmadığını görmek için teşhisi çalıştır.</p>
          </div>
        )}
      </section>

      {system && (
        <section className={page.section}>
          <UpdateCard system={system} />
        </section>
      )}

      <section className={page.section}>
        <h2>Bağlantılar</h2>
        <DriveConnection />
        {system?.mode === "studio" && <AiSettings />}
      </section>

      {system && (
        <section className={page.section}>
          <h2>Ortam</h2>
          <dl className={`${page.panel} ${styles.facts}`}>
            <Fact label="Mod" value={`${MODE_META[system.mode].name} (${system.mode})`} />
            <Fact label="Makine" value={system.hostname} />
            <Fact label="Platform" value={system.platform} />
            <Fact label="Node" value={system.node} />
            <Fact label="Sürüm" value={system.build?.rev ? `${system.version} · ${system.build.rev}` : system.version} />
            <Fact label="Sunucu başlangıcı" value={timeAgo(system.startedAt)} />
          </dl>
        </section>
      )}
    </div>
  );
}

function Fact({ label, value }) {
  return (
    <div className={styles.fact}>
      <dt>{label}</dt>
      <dd className="mono">{value}</dd>
    </div>
  );
}

function groupBy(list, fn) {
  return list.reduce((acc, item) => {
    (acc[fn(item)] ||= []).push(item);
    return acc;
  }, {});
}

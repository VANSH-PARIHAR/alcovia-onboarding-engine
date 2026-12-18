import clsx from "clsx";
import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import { api, usePoll } from "../lib/adminApi";
import { ErrorNote, Skeleton, STAGES, Tag, duration, istTime, stageLabel } from "../ui";
import { Page, useAdmin } from "./shared";

export default function OverviewPage() {
  const { overview: o, overviewError } = useAdmin();
  const hooks = usePoll(() => api.webhooks(), [], 4000);
  if (!o) return <Page title="Overview">{overviewError ? <ErrorNote error={overviewError} /> : <Skeleton className="h-64" />}</Page>;

  const counts = STAGES.map((s) => o.stageCounts[s] ?? 0);
  const total = counts.reduce((a, b) => a + b, 0);
  // Funnel from the server (everyone who ever reached each step); falls back to current counts.
  const rows = o.funnel?.length
    ? o.funnel.map((f, i) => ({ label: f.label, reached: f.count, here: counts[i] ?? 0 }))
    : STAGES.map((s, i) => ({ label: stageLabel(s), reached: counts.slice(i).reduce((a, b) => a + b, 0), here: counts[i] }));
  const max = Math.max(1, ...rows.map((r) => r.reached));

  return (
    <Page title="Overview" sub="How the whole intake is doing today, on the business clock.">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section className="panel p-5">
          <h2 className="mb-4 font-display text-[17px] font-semibold">From payment to active</h2>
          <div className="space-y-3">
            {rows.map((r, i) => (
              <div key={r.label} className="grid grid-cols-[150px_minmax(0,1fr)_88px] items-center gap-3 text-[13px]">
                <span className="text-ink-2">{r.label}</span>
                <div className="h-7 rounded bg-paper">
                  <motion.div
                    className={clsx("flex h-full items-center rounded px-2 text-[12px] font-semibold", i === rows.length - 1 ? "bg-ok text-white" : "bg-ink text-white")}
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.max(6, (r.reached / max) * 100)}%` }}
                    transition={{ type: "spring", stiffness: 120, damping: 22 }}
                  >
                    <span className="tnum">{r.reached}</span>
                  </motion.div>
                </div>
                <span className="text-right text-ink-3 tnum">{r.here} here now</span>
              </div>
            ))}
          </div>
          <p className="mt-4 text-[12.5px] text-ink-3">Bars count every family that ever reached the step. {total} families onboarding now.</p>
        </section>

        <section className="grid grid-cols-2 gap-px overflow-hidden rounded-[var(--radius-card)] border border-line bg-line">
          <Stat label="Median time to active" value={o.medianHoursToActive != null ? duration(o.medianHoursToActive * 3600) : "—"} />
          <Stat label="Needs attention" value={o.needsAttentionCount} tone={o.needsAttentionCount ? "signal" : undefined} to="/admin/attention" />
          <Stat label="Sent today" value={o.sentToday} />
          <Stat label="Failed today" value={o.failedToday} tone={o.failedToday ? "signal" : undefined} />
          <Stat label="Held for 08:00" value={o.heldNow} tone={o.heldNow ? "held" : undefined} />
          <Stat label="Paused · escalated" value={`${o.paused} · ${o.escalated}`} />
        </section>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="panel p-5 text-[13px]">
          <h2 className="mb-3 font-display text-[17px] font-semibold">Worker</h2>
          <div className="flex items-center gap-2">
            <span className={clsx("h-2.5 w-2.5 rounded-full", o.worker.alive ? "bg-[#2fb47a] beat" : "bg-signal")} />
            <span className="font-medium">{o.worker.alive ? "Running, ticks every 2 seconds" : "Stopped: nothing is being sent"}</span>
          </div>
          <p className="mt-1.5 text-ink-3 tnum">Last tick {o.worker.lastTickAt ? `${istTime(o.worker.lastTickAt)} IST (real time)` : "never"}.</p>
          <p className="mt-3 text-ink-2">Business clock {o.clock.istLabel} IST{o.clock.inQuietHours ? ", inside quiet hours" : ""}.</p>
        </section>
        <section className="panel p-5 text-[13px]">
          <h2 className="mb-3 font-display text-[17px] font-semibold">Latest payment webhooks</h2>
          {(hooks.data ?? []).length === 0 ? (
            <p className="text-ink-3">None yet. <b>Same webhook ×3</b> shows duplicates being ignored here.</p>
          ) : (
            <ul className="divide-y divide-line-2">
              {(hooks.data ?? []).slice(0, 8).map((w, i) => {
                const sig = (w.signatureOk ?? w.signature_ok) !== false;
                const dupN = Number((w as Record<string, unknown>).duplicateCount ?? (w.duplicate ? 1 : 0));
                const at = (w.receivedAt ?? w.received_at) as string | undefined;
                return (
                  <li key={String(w.id ?? i)} className="flex items-center gap-2 py-1.5">
                    <code className="truncate text-[11.5px]">{String(w.eventId ?? w.event_id ?? w.id ?? "")}</code>
                    <span className="ml-auto flex items-center gap-1.5">
                      {!sig ? <Tag tone="signal">Bad signature, rejected</Tag> : <Tag tone="ok">Accepted</Tag>}
                      {sig && dupN > 0 && <Tag>{dupN} duplicate{dupN === 1 ? "" : "s"} ignored</Tag>}
                      <span className="text-[12px] text-ink-3 tnum">{at ? istTime(at) : ""}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </Page>
  );
}

function Stat({ label, value, tone, to }: { label: string; value: string | number; tone?: "signal" | "held"; to?: string }) {
  const inner = (
    <>
      <div className="text-[12.5px] text-ink-3">{label}</div>
      <div className={clsx("mt-1 font-display text-[28px] font-semibold leading-none tnum", tone === "signal" && "text-signal", tone === "held" && "text-held")}>{value}</div>
    </>
  );
  return to ? <Link to={to} className="bg-surface p-4 hover:bg-paper/50">{inner}</Link> : <div className="bg-surface p-4">{inner}</div>;
}

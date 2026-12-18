import clsx from "clsx";
import { LayoutGroup, motion } from "framer-motion";
import { Columns3, Pause, Search, Table2, TriangleAlert } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, usePoll, type StudentRow } from "../lib/adminApi";
import { ChannelTag, Empty, ErrorNote, Skeleton, STAGES, StatusChip, StageSteps, Tag, duration, effectiveSendTime, istRelative, stageLabel } from "../ui";
import type { Settings } from "../lib/adminApi";
import { Page, useAdmin } from "./shared";

export default function Pipeline() {
  const [q, setQ] = useState("");
  const [view, setView] = useState<"board" | "table">(() => (localStorage.getItem("pipeline-view") as "board" | "table") ?? "board");
  const { data, error, refresh } = usePoll(() => api.students(), [], 2000);
  const { overview, now } = useAdmin();
  const settings = usePoll(() => api.settings(), [], 15000);
  const max = settings.data?.maxReminders ?? 3;
  const win: Win = { start: settings.data?.quietStart ?? "08:00", end: settings.data?.quietEnd ?? "20:00" };
  const setV = (v: "board" | "table") => { setView(v); localStorage.setItem("pipeline-view", v); };

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    const all = data ?? [];
    return s ? all.filter((r) => [r.studentName, r.parentName, r.parentPhone, r.parentEmail, r.croName].some((x) => x?.toLowerCase().includes(s))) : all;
  }, [data, q]);

  const stuck = (data ?? []).filter((r) => r.stuck).length;
  const sub = overview ? (
    <span className="tnum">
      {Object.values(overview.stageCounts).reduce((a, b) => a + b, 0)} families onboarding.{" "}
      <span className={stuck ? "font-semibold text-signal" : ""}>{stuck} stuck</span>, {overview.paused} paused, {overview.escalated} escalated, {overview.heldNow} messages waiting for 08:00.
      {overview.medianHoursToActive != null && <> Median time to active: {duration(overview.medianHoursToActive * 3600)}.</>}
    </span>
  ) : "Every family from payment to active, live.";

  return (
    <Page
      title="Pipeline"
      sub={sub}
      actions={
        <>
          <label className="relative">
            <span className="sr-only">Search families</span>
            <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" />
            <input className="input w-[220px] pl-8" placeholder="Search name, phone, CRO" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          <div className="segs" role="group" aria-label="View">
            <button className="seg inline-flex items-center gap-1.5" aria-pressed={view === "board"} onClick={() => setV("board")}><Columns3 size={14} /> Board</button>
            <button className="seg inline-flex items-center gap-1.5" aria-pressed={view === "table"} onClick={() => setV("table")}><Table2 size={14} /> Table</button>
          </div>
        </>
      }
    >
      {error && !data && <ErrorNote error={error} onRetry={refresh} />}
      {!data && !error && <div className="grid grid-cols-4 gap-4">{STAGES.map((s) => <Skeleton key={s} className="h-64" />)}</div>}
      {data && data.length === 0 && (
        <Empty title="No families yet">Use <b>Simulate payment</b> or <b>Grant trial</b> in the bar above to start one. It appears here within two seconds.</Empty>
      )}
      {data && data.length > 0 && (view === "board" ? <Board rows={rows} now={now} max={max} win={win} /> : <Table rows={rows} now={now} max={max} win={win} />)}
    </Page>
  );
}

function Board({ rows, now, max, win }: { rows: StudentRow[]; now: string; max: number; win: Win }) {
  return (
    <LayoutGroup>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {STAGES.map((stage, i) => {
          const col = rows.filter((r) => r.stage === stage).sort((a, b) => Number(b.stuck) - Number(a.stuck) || b.timeInStageSeconds - a.timeInStageSeconds);
          return (
            <section key={stage} className="min-w-0" aria-label={stageLabel(stage)}>
              <header className="mb-2.5 flex items-baseline gap-2 px-0.5">
                <span className="text-[11.5px] font-semibold text-ink-3 tnum">{i + 1}</span>
                <h2 className="font-display text-[16px] font-semibold">{stageLabel(stage)}</h2>
                <span className="ml-auto rounded-full bg-paper-2 px-2 py-px text-[12px] font-semibold text-ink-2 tnum">{col.length}</span>
              </header>
              <div className="space-y-2">
                {col.map((r) => <Card key={r.enrollmentId} r={r} now={now} max={max} win={win} />)}
                {col.length === 0 && <div className="rounded-[var(--radius-card)] border border-dashed border-line px-3 py-5 text-center text-[12.5px] text-ink-3">Nobody here</div>}
              </div>
            </section>
          );
        })}
      </div>
    </LayoutGroup>
  );
}

function Card({ r, now, max, win }: { r: StudentRow; now: string; max: number; win: Win }) {
  return (
    <motion.div layout layoutId={r.enrollmentId} transition={{ type: "spring", stiffness: 300, damping: 30 }}>
      <Link
        to={`/admin/students/${r.enrollmentId}`}
        className={clsx(
          "block rounded-[var(--radius-card)] border bg-surface px-3.5 py-3 transition-colors hover:border-ink",
          r.stuck || r.escalationLevel > 0 ? "border-signal/35 needs-person" : "border-line",
          r.paused && "bg-[repeating-linear-gradient(135deg,#fff_0_8px,#f4f6f5_8px_16px)]",
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate font-semibold">{r.studentName}</div>
            <div className="truncate text-[12.5px] text-ink-3">Grade {r.grade ?? "?"} · {r.parentName}</div>
          </div>
          <div className={clsx("shrink-0 text-right text-[12.5px] font-semibold tnum", r.stuck ? "text-signal" : "text-ink-2")} title="Time in this stage">
            {r.stuck && <TriangleAlert size={12} className="mr-0.5 inline -mt-0.5" aria-label="Stuck" />}
            {duration(r.timeInStageSeconds)}
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {r.paused && <Tag><Pause size={10} /> Paused</Tag>}
          {r.escalationLevel > 0 && <Tag tone="signal">Escalated L{r.escalationLevel}</Tag>}
          {r.source === "trial" && <Tag tone="night">Trial</Tag>}
          {r.remindersSent > 0 && <Tag tone={r.remindersSent >= max ? "held" : "quiet"}>Reminders {r.remindersSent} of {max}</Tag>}
        </div>
        {(r.lastDelivery || r.nextActionAt) && (
          <div className="mt-2.5 space-y-1 border-t border-line-2 pt-2 text-[12px] text-ink-2">
            {r.lastDelivery && (
              <div className="flex items-center gap-1.5">
                <StatusChip status={r.lastDelivery.status} size="sm" />
                <ChannelTag channel={r.lastDelivery.channel} className="text-[12px]" />
              </div>
            )}
            {r.nextActionAt && !r.paused && <NextLine at={r.nextActionAt} now={now} win={win} />}
          </div>
        )}
      </Link>
    </motion.div>
  );
}

function Table({ rows, now, max, win }: { rows: StudentRow[]; now: string; max: number; win: Win }) {
  return (
    <div className="panel overflow-x-auto">
      <table className="w-full min-w-[960px] text-[13px]">
        <thead>
          <tr className="border-b border-line text-left text-[12px] text-ink-3">
            {["Student", "Stage", "In stage", "Reminders", "Last message", "Next action", "CRO"].map((h) => <th key={h} className="px-3 py-2 font-semibold">{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.enrollmentId} className={clsx("border-b border-line-2 last:border-0 hover:bg-paper/60", (r.stuck || r.escalationLevel > 0) && "needs-person")}>
              <td className="px-3 py-2">
                <Link to={`/admin/students/${r.enrollmentId}`} className="font-semibold hover:underline">{r.studentName}</Link>
                <div className="text-[12px] text-ink-3">{r.parentName} · {r.parentPhone}</div>
              </td>
              <td className="px-3 py-2">
                <div className="flex flex-col gap-1">
                  <span>{stageLabel(r.stage)}</span>
                  <span className="flex gap-1"><StageSteps stage={r.stage} />{r.paused && <Tag>Paused</Tag>}{r.escalationLevel > 0 && <Tag tone="signal">L{r.escalationLevel}</Tag>}</span>
                </div>
              </td>
              <td className={clsx("px-3 py-2 tnum", r.stuck && "font-semibold text-signal")}>{duration(r.timeInStageSeconds)}{r.stuck && " · stuck"}</td>
              <td className="px-3 py-2 tnum">{r.remindersSent} of {max}</td>
              <td className="px-3 py-2">{r.lastDelivery ? <span className="flex items-center gap-1.5"><StatusChip status={r.lastDelivery.status} size="sm" /><ChannelTag channel={r.lastDelivery.channel} /></span> : <span className="text-ink-3">—</span>}</td>
              <td className="px-3 py-2 tnum text-ink-2">{r.paused ? "Paused" : r.nextActionAt ? <NextLine at={r.nextActionAt} now={now} win={win} bare /> : "—"}</td>
              <td className="px-3 py-2 text-ink-2">{r.croName ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type Win = { start: Settings["quietStart"]; end: Settings["quietEnd"] };

/** Never "lies": a time inside quiet hours is shown as when the family will actually hear from us. */
function NextLine({ at, now, win, bare }: { at: string; now: string; win: Win; bare?: boolean }) {
  const eff = effectiveSendTime(at, win.start, win.end);
  if (!eff.held) return bare ? <>{istRelative(at, now)}</> : <div className="tnum text-ink-3">Next: {istRelative(at, now)}</div>;
  return (
    <div className={clsx("tnum font-medium text-held", !bare && "rounded bg-held-bg/70 px-1.5 py-0.5 -mx-0.5")} title={`Due ${istRelative(at, now)}, inside quiet hours`}>
      {bare ? "" : "Next: "}{istRelative(eff.at, now)} · held for quiet hours
    </div>
  );
}

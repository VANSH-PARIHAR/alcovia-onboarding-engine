import clsx from "clsx";
import { ArrowDown, ArrowUp, RotateCcw, Save } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { api, ApiError, refreshAll, usePoll, type ChannelKey, type Settings, type Template } from "../lib/adminApi";
import { CHANNEL, ChannelTag, ErrorNote, MessagePreview, Skeleton, useToast } from "../ui";
import { Page, templateLabel } from "./shared";

const CHANNEL_KEY_LABEL: Record<ChannelKey, { label: string; hint: string }> = {
  onboarding_link: { label: "Onboarding link", hint: "Sent once when a family enrolls." },
  form_reminder: { label: "Form reminders", hint: "Until the parent submits the form." },
  apk_link: { label: "App download link", hint: "Sent once when the form is submitted." },
  apk_reminder: { label: "App login reminders", hint: "Until the student first logs in." },
  cro: { label: "Messages to CROs", hint: "Escalations and new-student alerts." },
  study_log_nudge: { label: "Study log nudges", hint: "Stage 6: daily, after onboarding." },
};

export default function SettingsPage() {
  const [tab, setTab] = useState<"rules" | "templates">("rules");
  return (
    <Page
      title="Settings"
      sub="How often the engine nudges families, through which channels, and what it says. Changes apply on the worker's next tick."
      actions={
        <div className="segs" role="tablist">
          <button className="seg" role="tab" aria-pressed={tab === "rules"} onClick={() => setTab("rules")}>Rules</button>
          <button className="seg" role="tab" aria-pressed={tab === "templates"} onClick={() => setTab("templates")}>Message templates</button>
        </div>
      }
    >
      {tab === "rules" ? <Rules /> : <Templates />}
    </Page>
  );
}

/* ------------------------------------------------------------------ */

function Rules() {
  const toast = useToast();
  const { data, error, refresh } = usePoll(() => api.settings(), [], 60000);
  const [s, setS] = useState<Settings | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (data && !s) setS(structuredClone(data)); }, [data, s]);
  const dirty = useMemo(() => !!s && !!data && JSON.stringify(s) !== JSON.stringify(data), [s, data]);

  if (error && !data) return <ErrorNote error={error} onRetry={refresh} />;
  if (!s) return <Skeleton className="h-96" />;

  const up = (f: (d: Settings) => void) => setS((prev) => { const n = structuredClone(prev!); f(n); return n; });

  async function save() {
    setBusy(true); setErrors([]);
    try {
      await api.saveSettings(s!);
      toast({ tone: "ok", text: "Settings saved", detail: "The worker uses them from its next tick." });
      await refresh();
      setS(null);
      refreshAll();
    } catch (e) {
      const list = e instanceof ApiError && Array.isArray(e.errors) ? (e.errors as string[]) : [e instanceof Error ? e.message : String(e)];
      setErrors(list);
      toast({ tone: "error", text: "Settings weren't saved", detail: list[0] });
    } finally { setBusy(false); }
  }

  const num = (v: number, set: (n: number) => void, unit: string, min = 0, max?: number) => (
    <span className="inline-flex items-center gap-2">
      <input type="number" className="input w-[84px] tnum" value={v} min={min} max={max} onChange={(e) => set(Number(e.target.value))} />
      <span className="text-[13px] text-ink-2">{unit}</span>
    </span>
  );

  return (
    <div className="space-y-4 pb-20">
      {errors.length > 0 && (
        <div className="rounded-lg border border-signal/30 bg-signal-wash px-4 py-3 text-[13px] text-signal" role="alert">
          <div className="font-semibold">The server rejected these settings:</div>
          <ul className="mt-1 list-disc pl-5">{errors.map((e) => <li key={e}>{e}</li>)}</ul>
        </div>
      )}

      <Section title="Sending window" hint="Messages are only sent inside this window, IST. Anything due outside it is held and released at the start.">
        <Row label="Send between">
          <input type="time" className="input tnum" value={s.quietStart} onChange={(e) => up((d) => { d.quietStart = e.target.value; })} />
          <span className="text-ink-3">and</span>
          <input type="time" className="input tnum" value={s.quietEnd} onChange={(e) => up((d) => { d.quietEnd = e.target.value; })} />
          <span className="text-[12.5px] text-ink-3">{s.timezone}</span>
        </Row>
      </Section>

      <Section title="Reminders and escalation">
        <Row label="Remind every">{num(s.reminderIntervalMinutes, (n) => up((d) => { d.reminderIntervalMinutes = n; }), `minutes (${(s.reminderIntervalMinutes / 60).toFixed(1).replace(/\.0$/, "")}h)`, 1)}</Row>
        <Row label="At most">{num(s.maxReminders, (n) => up((d) => { d.maxReminders = n; }), "reminders per stage", 0, 20)}</Row>
        <Row label="Then nudge the parent daily for">{num(s.escalation.dailyParentNudges, (n) => up((d) => { d.escalation.dailyParentNudges = n; }), "days")}</Row>
        <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 rounded-lg bg-paper px-3 py-2.5 text-[13px] text-ink-2 tnum">
          <span>After <b className="text-ink">{s.maxReminders} reminder{s.maxReminders === 1 ? "" : "s"}</b></span>
          <span className="text-ink-3">→</span><span>the CRO gets a call task</span>
          <span className="text-ink-3">→</span><span>the parent gets 1 nudge a day for <b className="text-ink">{s.escalation.dailyParentNudges} day{s.escalation.dailyParentNudges === 1 ? "" : "s"}</b></span>
          <span className="text-ink-3">→</span><span>it stops and appears in <b className="text-signal">Needs attention</b></span>
        </div>
        <Row label="Mark stuck after">{num(s.stuckAfterHours, (n) => up((d) => { d.stuckAfterHours = n; }), "hours in one stage", 1)}</Row>
        <Row label="Form links expire after">{num(s.linkExpiryDays, (n) => up((d) => { d.linkExpiryDays = n; }), "days", 1)}</Row>
      </Section>

      <Section title="Channels" hint="Every channel: send on all of them at once. First that works: try them in order, fall back on failure.">
        <div className="divide-y divide-line-2">
          {(Object.keys(CHANNEL_KEY_LABEL) as ChannelKey[]).filter((k) => s.channels[k]).map((k) => {
            const c = s.channels[k];
            const all: string[] = Object.keys(CHANNEL);
            const unused = all.filter((x) => !c.order.includes(x));
            return (
              <div key={k} className="grid grid-cols-1 gap-2 py-3 md:grid-cols-[220px_190px_minmax(0,1fr)] md:items-center">
                <div>
                  <div className="font-medium">{CHANNEL_KEY_LABEL[k].label}</div>
                  <div className="text-[12px] text-ink-3">{CHANNEL_KEY_LABEL[k].hint}</div>
                </div>
                <div className="segs w-fit">
                  <button className="seg" aria-pressed={c.routing === "all"} onClick={() => up((d) => { d.channels[k].routing = "all"; })}>Every channel</button>
                  <button className="seg" aria-pressed={c.routing === "single"} onClick={() => up((d) => { d.channels[k].routing = "single"; })}>First that works</button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {c.order.map((ch, i) => (
                    <span key={ch} className="inline-flex items-center gap-1 rounded-md border border-line bg-paper px-1.5 py-1">
                      {c.routing === "single" && <span className="text-[11px] font-semibold text-ink-3 tnum">{i + 1}</span>}
                      <ChannelTag channel={ch} />
                      <button aria-label={`Move ${ch} earlier`} disabled={i === 0} className="rounded p-0.5 text-ink-3 hover:text-ink disabled:opacity-30" onClick={() => up((d) => { const o = d.channels[k].order; [o[i - 1], o[i]] = [o[i], o[i - 1]]; })}><ArrowUp size={12} /></button>
                      <button aria-label={`Move ${ch} later`} disabled={i === c.order.length - 1} className="rounded p-0.5 text-ink-3 hover:text-ink disabled:opacity-30" onClick={() => up((d) => { const o = d.channels[k].order; [o[i + 1], o[i]] = [o[i], o[i + 1]]; })}><ArrowDown size={12} /></button>
                      <button aria-label={`Remove ${ch}`} disabled={c.order.length === 1} className="rounded px-0.5 text-[13px] text-ink-3 hover:text-signal disabled:opacity-30" onClick={() => up((d) => { d.channels[k].order.splice(i, 1); })}>×</button>
                    </span>
                  ))}
                  {unused.map((ch) => (
                    <button key={ch} className="rounded-md border border-dashed border-line px-2 py-1 text-[12px] text-ink-3 hover:border-ink hover:text-ink" onClick={() => up((d) => { d.channels[k].order.push(ch); })}>+ {CHANNEL[ch as keyof typeof CHANNEL].label}</button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </Section>

      <Section title="Retries" hint="A temporary failure is retried with growing waits, then the next channel is tried.">
        <Row label="Attempts per channel">{num(s.retry.maxAttemptsPerChannel, (n) => up((d) => { d.retry.maxAttemptsPerChannel = n; }), "tries", 1, 10)}</Row>
        <Row label="First wait">{num(s.retry.baseSeconds, (n) => up((d) => { d.retry.baseSeconds = n; }), "seconds, doubling each time", 1)}</Row>
        <Row label="Longest wait">{num(s.retry.capSeconds, (n) => up((d) => { d.retry.capSeconds = n; }), "seconds", 1)}</Row>
      </Section>

      <Section title="Failure injection (demo)" hint="Makes the mock providers fail at random, so you can watch retries and fallbacks happen. Keep at 0% for a clean run.">
        {(["whatsapp", "sms", "email"] as const).map((ch) => {
          const v = s.failureInjection[ch];
          return (
            <Row key={ch} label={<ChannelTag channel={ch} className="text-[13.5px] font-medium text-ink" />}>
              <input type="range" min={0} max={1} step={0.05} value={v} aria-label={`${ch} failure rate`}
                className={clsx("w-[260px]", v > 0 ? "accent-[var(--color-signal)]" : "accent-[var(--color-ink)]")}
                onChange={(e) => up((d) => { d.failureInjection[ch] = Number(e.target.value); })} />
              <span className={clsx("w-[110px] text-[13px] tnum", v > 0 ? "font-semibold text-signal" : "text-ink-3")}>{Math.round(v * 100)}% fail</span>
            </Row>
          );
        })}
      </Section>

      {s.stage6 && (
        <Section title="Daily study log (stage 6)" hint="After onboarding, students log study once a day. Missed days nudge the parent, then the CRO.">
          <Row label="Enabled"><input type="checkbox" checked={s.stage6.enabled} onChange={(e) => up((d) => { d.stage6.enabled = e.target.checked; })} className="h-4 w-4 accent-[var(--color-ink)]" /></Row>
          <Row label="Log due by"><input type="time" className="input tnum" value={s.stage6.studyLogDueBy} onChange={(e) => up((d) => { d.stage6.studyLogDueBy = e.target.value; })} /><span className="text-[13px] text-ink-2">IST</span></Row>
          <Row label="Nudge the parent after">{num(s.stage6.parentAfterMissedDays, (n) => up((d) => { d.stage6.parentAfterMissedDays = n; }), "missed days")}</Row>
          <Row label="Alert the CRO after">{num(s.stage6.croAfterMissedDays, (n) => up((d) => { d.stage6.croAfterMissedDays = n; }), "missed days")}</Row>
        </Section>
      )}

      <div className={clsx("fixed bottom-0 left-0 right-0 z-30 border-t border-line bg-surface/95 backdrop-blur transition-transform md:left-[208px]", dirty ? "translate-y-0" : "translate-y-full")}>
        <div className="mx-auto flex max-w-[1280px] items-center justify-end gap-3 px-8 py-3">
          <span className="mr-auto text-[13px] text-ink-2">You have unsaved changes.</span>
          <button className="btn" onClick={() => { setS(structuredClone(data!)); setErrors([]); }}><RotateCcw size={14} /> Discard</button>
          <button className="btn btn-primary" disabled={busy} onClick={save}><Save size={14} /> {busy ? "Saving…" : "Save settings"}</button>
        </div>
      </div>
    </div>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="panel p-5">
      <h2 className="font-display text-[17px] font-semibold">{title}</h2>
      {hint && <p className="mt-0.5 mb-3 max-w-[75ch] text-[12.5px] text-ink-3">{hint}</p>}
      <div className={clsx(!hint && "mt-3", "space-y-2.5")}>{children}</div>
    </section>
  );
}
function Row({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="grid grid-cols-1 items-center gap-1.5 md:grid-cols-[220px_minmax(0,1fr)]">
      <div className="text-[13.5px] text-ink-2">{label}</div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

/* ------------------------------------------------------------------ */

const SAMPLE: Record<string, string> = {
  studentName: "Aarav Mehta", studentFirstName: "Aarav", parentName: "Ritu", croName: "Farah",
  link: "http://localhost:5173/form/tok_8f2c", reminderNumber: "2", stage: "Awaiting form", daysMissed: "2",
};
const VARS = Object.keys(SAMPLE);
const render = (b: string) => b.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => SAMPLE[k] ?? `{{${k}}}`);

function Templates() {
  const toast = useToast();
  const { data, error, refresh } = usePoll(() => api.templates(), [], 60000);
  const [sel, setSel] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const id = (t: Template) => `${t.key}:${t.channel}`;
  const cur = data?.find((t) => id(t) === sel) ?? data?.[0];
  useEffect(() => { if (cur) { setSel(id(cur)); setDraft(cur.body); setErr(null); } }, [cur?.key, cur?.channel]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error && !data) return <ErrorNote error={error} onRetry={refresh} />;
  if (!data) return <Skeleton className="h-96" />;
  const unknownVars = [...draft.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]).filter((v) => !VARS.includes(v));
  const byKey = data.reduce<Record<string, Template[]>>((a, t) => ((a[t.key] ??= []).push(t), a), {});

  async function save() {
    if (!cur) return;
    setBusy(true); setErr(null);
    try {
      await api.saveTemplate({ key: cur.key, channel: cur.channel, body: draft });
      toast({ tone: "ok", text: "Template saved", detail: `${templateLabel(cur.key)}, ${CHANNEL[cur.channel as keyof typeof CHANNEL]?.label ?? cur.channel}. New messages use it.` });
      refresh();
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      setErr(m);
      toast({ tone: "error", text: "Template wasn't saved", detail: m });
    } finally { setBusy(false); }
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[250px_minmax(0,1fr)_minmax(0,1fr)]">
      <nav className="panel max-h-[70vh] overflow-y-auto p-2" aria-label="Templates">
        {Object.entries(byKey).map(([k, ts]) => (
          <div key={k} className="mb-1">
            <div className="px-2 pt-2 pb-1 text-[12px] font-semibold text-ink-3">{templateLabel(k)}</div>
            {ts.map((t) => (
              <button key={id(t)} onClick={() => setSel(id(t))} className={clsx("flex w-full items-center rounded px-2 py-1.5 text-left", sel === id(t) ? "bg-ink text-white" : "hover:bg-paper")}>
                <ChannelTag channel={t.channel} className={sel === id(t) ? "text-white" : ""} />
              </button>
            ))}
          </div>
        ))}
      </nav>
      {cur && (
        <>
          <section className="panel flex flex-col p-4">
            <h2 className="font-display text-[17px] font-semibold">{templateLabel(cur.key)}</h2>
            <div className="mb-3 text-[12.5px] text-ink-3"><code>{cur.key}</code> · {CHANNEL[cur.channel as keyof typeof CHANNEL]?.label ?? cur.channel}{cur.channel === "email" && ". The first line \"Subject: …\" becomes the subject."}</div>
            <textarea className="input code min-h-[220px] flex-1 leading-relaxed" value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="Template body" spellCheck={false} />
            <div className="mt-2 flex flex-wrap gap-1">
              {VARS.map((v) => (
                <button key={v} className="rounded border border-line bg-paper px-1.5 py-0.5 font-mono text-[11.5px] text-ink-2 hover:border-ink" onClick={() => setDraft((d) => d + `{{${v}}}`)}>{`{{${v}}}`}</button>
              ))}
            </div>
            {unknownVars.length > 0 && <p className="mt-2 text-[12.5px] font-medium text-signal">Unknown variable{unknownVars.length > 1 ? "s" : ""}: {unknownVars.map((v) => `{{${v}}}`).join(", ")}. They will be sent as typed.</p>}
            {err && <p className="mt-2 text-[12.5px] font-medium text-signal">{err}</p>}
            <div className="mt-3 flex justify-end gap-2">
              <button className="btn" disabled={draft === cur.body} onClick={() => setDraft(cur.body)}>Discard</button>
              <button className="btn btn-primary" disabled={busy || draft === cur.body} onClick={save}><Save size={14} /> {busy ? "Saving…" : "Save template"}</button>
            </div>
          </section>
          <section className="rounded-[var(--radius-card)] border border-line bg-paper-2 p-4">
            <div className="mb-3 text-[12.5px] font-semibold text-ink-3">Live preview, with sample family</div>
            <div className={cur.channel === "whatsapp" ? "rounded-lg bg-wa-wall p-3" : ""}>
              <MessagePreview channel={cur.channel} body={render(draft)} to="ritu.mehta@example.com" time="10:30" delivered />
            </div>
            <p className="mt-3 text-[12px] text-ink-3 tnum">{render(draft).length} characters{cur.channel === "sms" && render(draft).length > 160 ? `, ${Math.ceil(render(draft).length / 153)} SMS parts` : ""}</p>
          </section>
        </>
      )}
    </div>
  );
}

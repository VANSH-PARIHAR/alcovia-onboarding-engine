import clsx from "clsx";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, ChevronDown, Pause, Pencil, Play, RotateCcw, Send } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError, newRequestId, refreshAll, usePoll, type Delivery, type EventRow, type Message, type StudentDetail } from "../lib/adminApi";
import {
  ChannelTag, Empty, ErrorNote, MessagePreview, Modal, Skeleton, StageSteps, StatusChip, Tag,
  effectiveSendTime, istDateTime, istDay, istDayKey, istRelative, istTime, stageLabel, useToast,
} from "../ui";
import { Page, RECIPIENT_LABEL, templateLabel, tidy, useAdmin } from "./shared";
import { FixContactModal } from "./Modals";

type Item =
  | { at: string; kind: "event"; e: EventRow }
  | { at: string; kind: "message"; m: Message }
  | { at: string; kind: "sent"; m: Message; x: Delivery };

/** A delivery that went out noticeably later than the message was planned (quiet hours, retry, pause). */
const LATE_MS = 5 * 60000;
const sentLate = (m: Message, x: Delivery) => !!x.sentAt && Date.parse(x.sentAt) - Date.parse(m.createdAt) > LATE_MS;

const evAt = (e: EventRow) => (e.createdAt ?? e.at ?? "") as string;

function describeEvent(e: EventRow): { text: string; tone: "stage" | "signal" | "quiet" } {
  const r = describeEventRaw(e);
  return { ...r, text: tidy(r.text) };
}

function describeEventRaw(e: EventRow): { text: string; tone: "stage" | "signal" | "quiet" } {
  const type = String(e.type ?? e.kind ?? "event");
  const to = (e.toStage ?? (e as Record<string, unknown>).to_stage) as string | undefined;
  const reason = (e.reason as string | undefined) ?? "";
  if (to) return { text: `Moved to ${stageLabel(to)}${reason ? `: ${reason}` : ""}`, tone: "stage" };
  const human = type.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
  const signal = /fail|bounce|invalid|escalat|stuck|uncertain|dead/i.test(type);
  return { text: reason ? `${human}: ${reason}` : human, tone: signal ? "signal" : "quiet" };
}

export default function StudentPage() {
  const { id = "" } = useParams();
  const { data, error, refresh } = usePoll(() => api.student(id), [id], 2000);
  const settings = usePoll(() => api.settings(), [], 30000);

  if (error && !data) return <Page title="Student"><ErrorNote error={error} onRetry={refresh} /></Page>;
  if (!data) return <Page title="Loading…"><Skeleton className="h-24 mb-4" /><Skeleton className="h-96" /></Page>;
  return <Detail d={data} maxReminders={settings.data?.maxReminders ?? 3} />;
}

function Detail({ d, maxReminders }: { d: StudentDetail; maxReminders: number }) {
  const { now } = useAdmin();
  const toast = useToast();
  const [resendOpen, setResendOpen] = useState(false);
  const [resendKey, setResendKey] = useState(0);
  const [fixOpen, setFixOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const e = d.enrollment;
  const esc = Number(e.escalationLevel ?? e.escalation_level ?? 0);
  const remindersSent = Number(e.remindersSent ?? (e as Record<string, unknown>).reminders_sent ?? 0);

  const items: Item[] = [
    ...d.events.map((ev) => ({ at: evAt(ev), kind: "event" as const, e: ev })),
    ...d.messages.map((m) => ({ at: m.createdAt, kind: "message" as const, m })),
    ...d.messages.flatMap((m) => m.deliveries.filter((x) => sentLate(m, x)).map((x) => ({ at: x.sentAt!, kind: "sent" as const, m, x }))),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

  const pending = d.messages.flatMap((m) => m.deliveries.filter((x) => x.status === "held" || x.status === "queued").map((x) => ({ m, x })));
  const nextHeld = pending.filter((p) => p.x.heldReason !== "paused").map((p) => p.x.sendAfter).filter(Boolean).sort()[0] as string | undefined;
  const heldPaused = pending.filter((p) => p.x.heldReason === "paused").length;

  async function togglePause() {
    setBusy(true);
    try {
      if (e.paused) { await api.resume(e.id); toast({ tone: "ok", text: "Automation resumed", detail: "Reminders and escalations will continue from where they stopped." }); }
      else { await api.pause(e.id); toast({ tone: "ok", text: "Automation paused", detail: "No reminders or escalations until you resume." }); }
      refreshAll();
    } catch (err) {
      toast({ tone: "error", text: e.paused ? "Automation wasn't resumed" : "Automation wasn't paused", detail: err instanceof ApiError ? err.message : String(err) });
    } finally { setBusy(false); }
  }

  // group timeline by IST day
  let lastDay = "";

  return (
    <Page
      title={String(d.student.name ?? "Student")}
      sub={
        <span className="flex flex-wrap items-center gap-2">
          <Link to="/admin" className="inline-flex items-center gap-1 text-ink-2 hover:text-ink"><ArrowLeft size={14} /> Pipeline</Link>
          <span className="text-line">|</span>
          <StageSteps stage={e.stage} />
          <span className="font-medium text-ink">{stageLabel(e.stage)}</span>
          {e.paused && <Tag><Pause size={10} /> Paused</Tag>}
          {esc > 0 && <Tag tone="signal">Escalated L{esc}</Tag>}
          {e.source === "trial" && <Tag tone="night">Trial</Tag>}
        </span>
      }
      actions={
        <>
          <button className={clsx("btn", e.paused ? "btn-primary" : "")} disabled={busy} onClick={togglePause}>
            {e.paused ? <><Play size={14} /> Resume automation</> : <><Pause size={14} /> Pause automation</>}
          </button>
          <button className="btn" onClick={() => { setResendKey((k) => k + 1); setResendOpen(true); }}><RotateCcw size={14} /> Resend step</button>
          <button className="btn" onClick={() => setFixOpen(true)}><Pencil size={14} /> Fix contact</button>
        </>
      }
    >
      {/* next line: the loudest thing */}
      <div className={clsx("mb-5 flex flex-wrap items-center gap-3 rounded-[var(--radius-card)] px-4 py-3 text-[13.5px]", e.paused ? "bg-quiet-bg text-quiet" : nextHeld ? "bg-held-bg text-held" : "bg-surface border border-line")}>
        <span className="font-semibold">Next</span>
        {e.paused ? (
          <span>Nothing sends while automation is paused{heldPaused ? `: ${heldPaused} message${heldPaused === 1 ? " is" : "s are"} held and will go out when you resume` : ". Resume it to continue"}.</span>
        ) : pending.length ? (
          <span className="tnum">
            {templateLabel(pending[0].m.templateKey)} to the {RECIPIENT_LABEL[pending[0].m.recipientType]?.toLowerCase() ?? pending[0].m.recipientType}
            {nextHeld ? <>, held for quiet hours, sends <b>{istRelative(nextHeld, now)}</b> IST</> : ", queued for the worker"}
            {pending.length > 1 && ` (+${pending.length - 1} more)`}
          </span>
        ) : e.stage === "ACTIVE" ? (
          <span>Onboarding complete. Nothing left to send.</span>
        ) : (
          <span>Waiting for the family. The next reminder is planned by the worker.</span>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        {/* story */}
        <section aria-label="Timeline">
          {items.length === 0 && <Empty title="Nothing has happened yet" />}
          <ol className="relative">
            {items.map((it, idx) => {
              const day = it.at ? istDayKey(it.at) : "";
              const header = day !== lastDay;
              lastDay = day;
              return (
                <li key={it.kind === "event" ? "e" + (it.e.id ?? idx) : it.kind === "sent" ? "s" + it.x.id : "m" + it.m.id}>
                  {header && it.at && <div className="sticky top-[120px] z-10 -mx-1 mb-2 mt-4 first:mt-0 bg-paper px-1 py-1 text-[12.5px] font-semibold text-ink-3">{istDay(it.at)}</div>}
                  <div className="grid grid-cols-[52px_18px_minmax(0,1fr)] gap-x-2">
                    <div className="pt-[9px] text-right text-[12.5px] text-ink-3 tnum">{istTime(it.at)}</div>
                    <div className="relative flex justify-center">
                      <span className="absolute inset-y-0 w-px bg-line" />
                      <span className={clsx("relative mt-[13px] h-2.5 w-2.5 rounded-full border-2 border-paper",
                        it.kind === "message" ? "bg-ink" : it.kind === "sent" ? "bg-ok" : describeEvent(it.e).tone === "signal" ? "bg-signal" : describeEvent(it.e).tone === "stage" ? "bg-marigold" : "bg-ink-3")} />
                    </div>
                    <div className="pb-2.5">{it.kind === "event" ? <EventLine e={it.e} /> : it.kind === "sent" ? <SentLine m={it.m} x={it.x} /> : <MessageRow m={it.m} now={now} />}</div>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>

        {/* side */}
        <aside className="space-y-4">
          <div className="panel p-4">
            <h2 className="mb-2.5 font-display text-[16px] font-semibold">Contacts</h2>
            <Contact role="Parent" p={d.parent} />
            <Contact role={`Student, grade ${d.student.grade ?? "?"}`} p={d.student} />
            {d.cro && <Contact role="CRO" p={d.cro} />}
          </div>
          <div className="panel p-4 text-[13px]">
            <h2 className="mb-2.5 font-display text-[16px] font-semibold">Automation</h2>
            <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 tnum">
              <dt className="text-ink-3">Reminders</dt><dd className={remindersSent >= maxReminders ? "font-semibold text-held" : ""}>{remindersSent} of {maxReminders}</dd>
              <dt className="text-ink-3">Escalation</dt><dd className={esc ? "font-semibold text-signal" : ""}>{esc ? `Level ${esc}` : "None"}</dd>
              <dt className="text-ink-3">Source</dt><dd>{e.source === "trial" ? "Trial" : "Payment"}</dd>
              <dt className="text-ink-3">State</dt><dd>{e.paused ? "Paused" : "Running"}</dd>
            </dl>
          </div>
          <div className="panel p-4 text-[13px]">
            <h2 className="mb-2.5 font-display text-[16px] font-semibold">In-app answers</h2>
            {d.answers.length === 0 ? (
              <p className="text-ink-3">{e.stage === "IN_APP_ONBOARDING" ? "The student has logged in but hasn't answered yet." : "Shown here once the student answers in the app."}</p>
            ) : (
              <ol className="space-y-2.5">
                {d.answers.map((a, i) => (
                  <li key={a.questionId + i}>
                    <div className="text-ink-3">{a.prompt ?? a.questionId}</div>
                    <div className="font-medium">{Array.isArray(a.answer) ? a.answer.join(", ") : String(a.answer)}</div>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </aside>
      </div>
      <FixContactModal open={fixOpen} onClose={() => setFixOpen(false)} enrollmentId={e.id} name={String(d.student.name ?? "")} />
      <ResendModal key={resendKey} open={resendOpen} onClose={() => setResendOpen(false)} enrollmentId={e.id} stage={e.stage} name={String(d.student.name ?? "")} />
    </Page>
  );
}

function Contact({ role, p }: { role: string; p: { name?: string; phone?: string | null; email?: string | null } }) {
  return (
    <div className="mb-3 last:mb-0 text-[13px]">
      <div className="text-[12px] text-ink-3">{role}</div>
      <div className="font-medium">{p.name ?? "—"}</div>
      <div className="text-ink-2 tnum">{p.phone || <span className="text-ink-3">No phone</span>}</div>
      <div className="text-ink-2 break-all">{p.email || <span className="text-ink-3">No email</span>}</div>
    </div>
  );
}

function EventLine({ e }: { e: EventRow }) {
  const { text, tone } = describeEvent(e);
  return (
    <div className={clsx("py-2 text-[13px]", tone === "stage" ? "font-semibold text-ink" : tone === "signal" ? "text-signal" : "text-ink-2")}>
      {text}
      {e.actor && <span className="ml-1.5 text-[12px] font-normal text-ink-3">by {String(e.actor)}</span>}
    </div>
  );
}

function SentLine({ m, x }: { m: Message; x: Delivery }) {
  const quiet = x.heldReason === "quiet_hours" || effectiveSendTime(m.createdAt).held;
  const why = x.heldReason === "paused" ? "after automation resumed" : quiet ? "after quiet hours" : x.attempts > 1 ? `on attempt ${x.attempts}` : "later than planned";
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 py-2 text-[13px]">
      <span className="font-semibold text-ok">Sent at {istTime(x.sentAt)} {why}</span>
      <span className="text-ink-2">{templateLabel(m.templateKey)}, planned {istTime(m.createdAt)} {istDay(m.createdAt).split(" ")[0]}</span>
      <span className="inline-flex items-center gap-1"><ChannelTag channel={x.channel} className="text-[12px]" /><StatusChip status={x.status} size="sm" /></span>
    </div>
  );
}

function MessageRow({ m, now }: { m: Message; now: string }) {
  const [open, setOpen] = useState(false);
  // The server's message.status is the truth: 'failed' only when every leg failed. One failed leg beside a delivered one is healthy.
  const attention = ["failed", "dead", "uncertain", "bounced"].includes(m.status);
  return (
    <div className={clsx("rounded-[var(--radius-card)] border bg-surface", attention ? "border-signal/30 needs-person" : "border-line")}>
      <button className="flex w-full flex-wrap items-center gap-x-3 gap-y-1.5 px-3.5 py-2.5 text-left" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="font-semibold">{templateLabel(m.templateKey)}</span>
        <span className="text-[12.5px] text-ink-3">to {RECIPIENT_LABEL[m.recipientType] ?? m.recipientType}{m.routing === "single" ? ", first channel that works" : m.routing === "all" ? ", every channel" : ""}</span>
        <span className="ml-auto flex flex-wrap items-center gap-1.5">
          {m.deliveries.map((x) => (
            <span key={x.id} className="inline-flex items-center gap-1">
              <ChannelTag channel={x.channel} className="text-[12px]" />
              <StatusChip status={x.status} size="sm" heldReason={x.heldReason} />
              {sentLate(m, x) && (
                <span className="text-[12px] font-medium text-ok tnum" title={`Planned ${istDateTime(m.createdAt)} IST, sent ${istDateTime(x.sentAt)} IST`}>
                  {istTime(x.sentAt)} {istDay(x.sentAt!).split(" ")[0]}
                </span>
              )}
            </span>
          ))}
          {m.deliveries.length === 0 && <StatusChip status={m.status} size="sm" />}
          <ChevronDown size={15} className={clsx("text-ink-3 transition-transform", open && "rotate-180")} />
        </span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.22 }} className="overflow-hidden">
            <div className="space-y-3 border-t border-line-2 px-3.5 py-3">
              {m.deliveries.map((x) => <DeliveryRow key={x.id} x={x} now={now} />)}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function DeliveryRow({ x, now }: { x: Delivery; now: string }) {
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-[220px_minmax(0,1fr)]">
      <div className="space-y-1 text-[12.5px]">
        <div className="flex items-center gap-2"><ChannelTag channel={x.channel} /><StatusChip status={x.status} size="sm" heldReason={x.heldReason} /></div>
        <div className="text-ink-2 break-all tnum">{x.toAddress}</div>
        <div className="text-ink-3 tnum">{x.attempts} attempt{x.attempts === 1 ? "" : "s"}</div>
        {x.status === "held" && x.heldReason === "paused" && <div className="font-semibold text-held">Held · enrollment paused. Goes out when you resume automation.</div>}
        {x.status === "held" && x.heldReason !== "paused" && x.sendAfter && (
          <div className="font-semibold text-held tnum">{x.heldReason === "quiet_hours" ? "Held for quiet hours. " : "Held. "}Sends {istRelative(x.sendAfter, now)} IST</div>
        )}
        {x.status === "queued" && x.sendAfter && <div className="text-ink-2 tnum">Due {istRelative(x.sendAfter, now)}</div>}
        {x.sentAt && <div className="text-ink-3 tnum">Sent {istRelative(x.sentAt, now)}</div>}
        {x.deliveredAt && <div className="text-ok tnum">Delivered {istRelative(x.deliveredAt, now)}</div>}
        {x.lastError && <div className="text-signal break-words">{x.errorClass ? `${x.errorClass}: ` : ""}{x.lastError}</div>}
      </div>
      <div className="rounded-lg bg-paper p-3">
        {x.body ? <MessagePreview channel={x.channel} body={x.body} to={x.toAddress} time={istTime(x.sentAt ?? x.sendAfter ?? now)} delivered={x.status === "delivered"} /> : <span className="text-[12.5px] text-ink-3">Body is rendered at send time.</span>}
      </div>
    </div>
  );
}

const STEPS = [
  { k: "onboarding_link" as const, label: "Onboarding form link", hint: "A fresh form link to the parent.", stages: ["AWAITING_FORM"] },
  { k: "apk_link" as const, label: "App download link", hint: "The app link to the parent (and the student if we have a phone).", stages: ["AWAITING_FIRST_LOGIN"] },
  { k: "reminder" as const, label: "A reminder now", hint: "The reminder for the current stage, outside the schedule. Quiet hours still apply.", stages: ["AWAITING_FORM", "AWAITING_FIRST_LOGIN"] },
];

function ResendModal({ open, onClose, enrollmentId, stage, name }: { open: boolean; onClose: () => void; enrollmentId: string; stage: string; name: string }) {
  const toast = useToast();
  const [step, setStep] = useState<(typeof STEPS)[number]["k"]>(stage === "AWAITING_FIRST_LOGIN" ? "apk_link" : "onboarding_link");
  const [requestId] = useState(newRequestId); // fresh per open: the parent remounts this with a new key
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    try {
      const r = await api.resend(enrollmentId, step, requestId);
      toast({ tone: "ok", text: r?.queued === false ? "Already resent" : "Resend queued", detail: r?.queued === false ? "This exact request was already handled." : `${STEPS.find((s) => s.k === step)?.label} for ${name}. Quiet hours still apply.` });
      refreshAll();
      onClose();
    } catch (err) {
      toast({ tone: "error", text: "Resend wasn't queued", detail: err instanceof ApiError ? err.message : String(err) });
    } finally { setBusy(false); }
  }
  return (
    <Modal open={open} onClose={onClose} title={`Resend a step to ${name.split(" ")[0] || "this family"}`}>
      <div className="space-y-2">
        {STEPS.map((s) => {
          const fits = s.stages.includes(stage);
          return (
            <label key={s.k} className={clsx("flex cursor-pointer gap-3 rounded-lg border px-3 py-2.5", step === s.k ? "border-ink" : "border-line", !fits && "opacity-60")}>
              <input type="radio" name="step" checked={step === s.k} onChange={() => setStep(s.k)} className="mt-1 accent-[var(--color-ink)]" />
              <span>
                <span className="block font-semibold text-[13.5px]">{s.label}</span>
                <span className="block text-[12.5px] text-ink-3">{s.hint}{!fits && " Not the usual step for this stage."}</span>
              </span>
            </label>
          );
        })}
      </div>
      <div className="mt-5 flex items-center justify-between gap-3">
        <span className="hint">Request <code className="text-[11px]">{requestId.slice(0, 8)}</code>: a double click sends once.</span>
        <button className="btn btn-primary" disabled={busy} onClick={go}><Send size={14} /> {busy ? "Queuing…" : "Resend"}</button>
      </div>
    </Modal>
  );
}

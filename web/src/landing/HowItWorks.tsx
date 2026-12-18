import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, ArrowRight, ShieldCheck, Sparkles, UserCheck } from "lucide-react";
import "./fonts";

/* A one-screen explainer for the reasoning half of the Loom. Step with the arrow keys. */

const PANELS = [
  { key: "architecture", tab: "Architecture", title: "One service, one database, one source of truth" },
  { key: "stages", tab: "Stages", title: "Four stages, changed only by a guarded update" },
  { key: "idempotency", tab: "No duplicates", title: "Duplicates are stopped by constraints, not by hope" },
  { key: "delivery", tab: "Deliveries", title: "Every send is a small state machine, and nothing fails silently" },
  { key: "quiet", tab: "Quiet hours", title: "Quiet hours, worked through: pay at 17:30" },
  { key: "decisions", tab: "Questions + LLM", title: "Rules decide. An LLM only helps, and a person approves" },
  { key: "metrics", tab: "Metrics", title: "What I'd watch, and why" },
  { key: "scale", tab: "At 10,000", title: "What breaks first at 10,000 students" },
] as const;

export default function HowItWorks() {
  const [i, setI] = useState(() => {
    const n = Number(location.hash.slice(1));
    return Number.isInteger(n) && n >= 1 && n <= PANELS.length ? n - 1 : 0;
  });
  useEffect(() => {
    history.replaceState(null, "", `#${i + 1}`);
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      if (e.key === "ArrowRight") setI((x) => Math.min(PANELS.length - 1, x + 1));
      if (e.key === "ArrowLeft") setI((x) => Math.max(0, x - 1));
    };
    const onHash = () => {
      const n = Number(location.hash.slice(1));
      if (Number.isInteger(n) && n >= 1 && n <= PANELS.length) setI(n - 1);
    };
    addEventListener("keydown", onKey);
    addEventListener("hashchange", onHash);
    return () => {
      removeEventListener("keydown", onKey);
      removeEventListener("hashchange", onHash);
    };
  }, [i]);
  const p = PANELS[i];

  return (
    <div className="fam flex min-h-dvh flex-col bg-(--f-paper)">
      <header className="mx-auto flex w-full max-w-[1240px] items-center justify-between gap-6 px-6 pt-5 sm:px-10">
        <Link to="/" className="display text-[22px] font-bold">
          alcovia<span className="text-(--f-marigold)">.</span>
        </Link>
        <nav aria-label="Sections" className="flex flex-wrap justify-end gap-1">
          {PANELS.map((x, n) => (
            <button
              key={x.key}
              onClick={() => setI(n)}
              aria-current={n === i ? "step" : undefined}
              className={`rounded-full px-3 py-1.5 text-[13px] font-medium transition ${
                n === i ? "bg-(--f-ink) text-white" : "text-(--f-muted) hover:bg-white hover:text-(--f-ink)"
              }`}
            >
              {x.tab}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto flex w-full max-w-[1240px] flex-1 flex-col px-6 pb-6 pt-8 sm:px-10">
        <AnimatePresence mode="wait">
          <motion.section
            key={p.key}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.3, ease: [0.2, 0.7, 0.2, 1] }}
            className="flex flex-1 flex-col"
          >
            <p className="mb-2 text-[14px] text-(--f-muted)">
              {i + 1} of {PANELS.length}
            </p>
            <h1 className="display mb-8 max-w-[900px] text-[34px] font-bold leading-[1.05] sm:text-[44px]">{p.title}</h1>
            <div className="flex-1">
              {p.key === "architecture" && <Architecture />}
              {p.key === "stages" && <Stages />}
              {p.key === "idempotency" && <Idempotency />}
              {p.key === "delivery" && <Delivery />}
              {p.key === "quiet" && <Quiet />}
              {p.key === "decisions" && <Decisions />}
              {p.key === "metrics" && <Metrics />}
              {p.key === "scale" && <Scale />}
            </div>
          </motion.section>
        </AnimatePresence>

        <footer className="mt-8 flex items-center justify-between border-t border-(--f-line) pt-4 text-[13.5px] text-(--f-muted)">
          <span>Use ← and → to step through.</span>
          <span className="flex gap-2">
            <button
              disabled={i === 0}
              onClick={() => setI(i - 1)}
              className="grid size-10 place-items-center rounded-full bg-white ring-1 ring-(--f-line) disabled:opacity-40"
              aria-label="Previous"
            >
              <ArrowLeft size={17} />
            </button>
            <button
              disabled={i === PANELS.length - 1}
              onClick={() => setI(i + 1)}
              className="grid size-10 place-items-center rounded-full bg-(--f-ink) text-white disabled:opacity-40"
              aria-label="Next"
            >
              <ArrowRight size={17} />
            </button>
          </span>
        </footer>
      </main>
    </div>
  );
}

/* ---------- shared bits ---------- */

const INK = "#1a2030";
const NIGHT = "#262c52";
const GOLD = "#e0a21a";
const MUTED = "#5b6273";
const LINE = "#c9cfcc";
const RED = "#a32a22";
const GREEN = "#2f7a4f";

function Arrowheads() {
  return (
    <defs>
      {[
        ["ah", INK],
        ["ah-gold", GOLD],
        ["ah-red", RED],
        ["ah-muted", MUTED],
      ].map(([id, c]) => (
        <marker key={id} id={id} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill={c} />
        </marker>
      ))}
    </defs>
  );
}

const halo = { paintOrder: "stroke" as const, stroke: "#eef1ef", strokeWidth: 5, strokeLinejoin: "round" as const };

function Aside({ children }: { children: ReactNode }) {
  return <div className="space-y-4 text-[15px] leading-relaxed text-(--f-muted)">{children}</div>;
}

function Point({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="mb-1 text-[15.5px] font-semibold text-(--f-ink)">{title}</h3>
      <p>{children}</p>
    </div>
  );
}

function Two({ left, right }: { left: ReactNode; right: ReactNode }) {
  return <div className="grid items-start gap-10 lg:grid-cols-[1.7fr_1fr]">{left}{right}</div>;
}

/* ---------- (a) architecture ---------- */

function Architecture() {
  const inputs = ["Razorpay webhook", "Admin panel", "Parent form", "Student app", "Provider callbacks"];
  const loop = ["Process the webhook inbox", "Plan due reminders", "Send due deliveries", "Run engagement rules", "Write a heartbeat"];
  return (
    <Two
      left={
        <svg viewBox="0 0 900 380" className="w-full" role="img" aria-label="Five inputs flow into one service with a worker loop, which reads and writes one Postgres database">
          <Arrowheads />
          {inputs.map((t, n) => {
            const y = 22 + n * 70;
            return (
              <g key={t}>
                <rect x="0" y={y} width="180" height="48" rx="10" fill="#fff" stroke={LINE} />
                <text x="90" y={y + 29} textAnchor="middle" fontSize="15" fill={INK} fontWeight="600">
                  {t}
                </text>
                <line x1="182" y1={y + 24} x2="252" y2={y + 24} stroke={INK} strokeWidth="1.5" className="flow" markerEnd="url(#ah)" />
              </g>
            );
          })}
          <rect x="258" y="6" width="342" height="368" rx="18" fill={NIGHT} />
          <text x="282" y="40" fontSize="18" fill="#fff" fontWeight="700" fontFamily="Bricolage Grotesque, sans-serif">
            One Bun + Hono service
          </text>
          <rect x="282" y="58" width="294" height="62" rx="10" fill="#323a68" />
          <text x="298" y="84" fontSize="14" fill="#fff" fontWeight="600">HTTP routes</text>
          <text x="298" y="105" fontSize="13" fill="#c3c8e4">webhooks, admin, form, app</text>
          <text x="282" y="148" fontSize="14" fill={GOLD} fontWeight="600">Worker loop, every 2 seconds</text>
          {loop.map((t, n) => (
            <g key={t}>
              <rect x="282" y={160 + n * 41} width="294" height="33" rx="8" fill="#323a68" />
              <text x="298" y={181 + n * 41} fontSize="13.5" fill="#fff">
                {n + 1}. {t}
              </text>
            </g>
          ))}
          <line x1="604" y1="170" x2="676" y2="170" stroke={GOLD} strokeWidth="2" className="flow" markerEnd="url(#ah-gold)" markerStart="url(#ah-gold)" />
          <text x="640" y="158" textAnchor="middle" fontSize="12" fill={MUTED}>SQL, one</text>
          <text x="640" y="196" textAnchor="middle" fontSize="12" fill={MUTED}>transaction</text>
          <g>
            <path d="M684,92 v170 a106,24 0 0 0 212,0 v-170" fill="#fff" stroke={INK} strokeWidth="1.5" />
            <ellipse cx="790" cy="92" rx="106" ry="24" fill="#fbefd2" stroke={INK} strokeWidth="1.5" />
            <text x="790" y="97" textAnchor="middle" fontSize="17" fontWeight="700" fill={INK} fontFamily="Bricolage Grotesque, sans-serif">
              Postgres
            </text>
            {["stages + next action", "messages + deliveries", "the outbox", "app_now() clock", "unique constraints"].map((t, n) => (
              <text key={t} x="790" y={150 + n * 25} textAnchor="middle" fontSize="13.5" fill={INK}>
                {t}
              </text>
            ))}
          </g>
        </svg>
      }
      right={
        <Aside>
          <Point title="A restart loses nothing">Every stage, due time and send attempt is a row. The worker just picks up what is due.</Point>
          <Point title="Why not a queue?">BullMQ needs Redis, which can't join a Postgres transaction, so I'd still need an outbox. pg-boss is the named upgrade; my tables already have its shape.</Point>
          <Point title="Why not Temporal or Inngest?">Workflow state would live outside my database, and real-time sleeps break the fast-forward clock.</Point>
          <Point title="Why not microservices?">At 1,000 students one process is plenty. Two deployables are two things to keep in sync.</Point>
        </Aside>
      }
    />
  );
}

/* ---------- (b) stages ---------- */

function Stages() {
  const stages = ["Awaiting form", "Awaiting app login", "In-app onboarding", "Active"];
  const triggers = ["parent submits the form", "first sign-in in the app", "last question answered"];
  return (
    <div className="space-y-10">
      <svg viewBox="0 0 1000 150" className="w-full" role="img" aria-label="Four stages in a row, each moved by one event">
        <Arrowheads />
        {stages.map((s, n) => {
          const x = n * 260;
          return (
            <g key={s}>
              <rect x={x} y="30" width="200" height="70" rx="14" fill={n === 3 ? GOLD : "#fff"} stroke={n === 3 ? GOLD : INK} strokeWidth="1.5" />
              <text x={x + 100} y="72" textAnchor="middle" fontSize="18" fontWeight="700" fill={INK} fontFamily="Bricolage Grotesque, sans-serif">
                {s}
              </text>
              {n < 3 && (
                <>
                  <line x1={x + 204} y1="65" x2={x + 256} y2="65" stroke={INK} strokeWidth="1.5" markerEnd="url(#ah)" />
                  <text x={x + 230} y="128" textAnchor="middle" fontSize="13" fill={MUTED}>
                    {triggers[n]}
                  </text>
                </>
              )}
            </g>
          );
        })}
        <text x="0" y="18" fontSize="13" fill={MUTED}>payment or trial</text>
      </svg>
      <div className="grid gap-6 md:grid-cols-3">
        <div className="rounded-2xl bg-white p-5 ring-1 ring-(--f-line)">
          <h3 className="mb-2 text-[15.5px] font-semibold">The only way a stage changes</h3>
          <pre className="overflow-x-auto rounded-lg bg-(--f-paper) p-3 font-mono text-[12.5px] leading-relaxed">
{`UPDATE enrollments SET stage = $to
 WHERE id = $id AND stage = $from
-- + an event row, same transaction`}
          </pre>
          <p className="mt-3 text-[14px] text-(--f-muted)">Zero rows back means someone already moved it. A double submit is harmless.</p>
        </div>
        <div className="rounded-2xl bg-white p-5 ring-1 ring-(--f-line)">
          <h3 className="mb-2 text-[15.5px] font-semibold">Beside the stage, not a stage</h3>
          <p className="text-[14px] leading-relaxed text-(--f-muted)">
            <b className="text-(--f-ink)">Paused</b> stops automation without losing where the student is.{" "}
            <b className="text-(--f-ink)">Escalation level</b> climbs 0 → 1 → 2 → 3 as reminders run out. Resume or fix, and the stage is still right.
          </p>
        </div>
        <div className="rounded-2xl bg-white p-5 ring-1 ring-(--f-line)">
          <h3 className="mb-2 text-[15.5px] font-semibold">Escalation, in order</h3>
          <ol className="space-y-1.5 text-[14px] text-(--f-muted)">
            <li>3 reminders, every 4 hours, inside 08:00–20:00</li>
            <li>A CRO call task, owned and visible</li>
            <li>1 parent nudge a day, 3 times</li>
            <li>Stop, and keep it in Needs attention</li>
          </ol>
        </div>
      </div>
    </div>
  );
}

/* ---------- (c) idempotency ---------- */

function Idempotency() {
  const layers = [
    { k: "Webhook inbox", c: "PRIMARY KEY (event_id)", d: "The same Razorpay event, retried, is stored once." },
    { k: "Enrollment", c: "UNIQUE (source, source_ref)", d: "payment.captured and order.paid are different events for one payment. One student." },
    { k: "Message", c: "UNIQUE (dedupe_key)", d: "'enr:42:form_reminder:2'. If the planner runs twice, the second insert does nothing." },
    { k: "Provider", c: "idempotency key = delivery id", d: "A crash after the provider accepted re-sends the same key, and the provider drops it." },
  ];
  return (
    <Two
      left={
        <div className="relative space-y-3">
          {layers.map((l, n) => (
            <motion.div
              key={l.k}
              initial={{ opacity: 0, x: -12 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.15 + n * 0.18 }}
              className="grid grid-cols-[150px_1fr] items-center gap-5 rounded-2xl bg-white p-5 ring-1 ring-(--f-line)"
              style={{ marginLeft: n * 28 }}
            >
              <div>
                <p className="text-[13px] text-(--f-muted)">Layer {n + 1}</p>
                <p className="display text-[20px] font-bold">{l.k}</p>
              </div>
              <div>
                <code className="rounded bg-[#fbefd2] px-2 py-0.5 font-mono text-[13px]">{l.c}</code>
                <p className="mt-2 text-[14px] text-(--f-muted)">{l.d}</p>
              </div>
            </motion.div>
          ))}
        </div>
      }
      right={
        <Aside>
          <WebhookDots />
          <Point title="The outbox pattern">The stage change and its messages commit in one transaction. There is never a moved stage with no message, or the reverse.</Point>
          <Point title="Manual resend">Uses a key made once per click, so a deliberate resend works and a double-click doesn't.</Point>
        </Aside>
      }
    />
  );
}

function WebhookDots() {
  return (
    <div className="rounded-2xl bg-(--f-night) p-5 text-white">
      <p className="mb-4 text-[14px] text-white/70">The same webhook, three times</p>
      <div className="relative h-16">
        {[0, 1, 2].map((n) => (
          <motion.span
            key={n}
            className="absolute top-1/2 size-4 -translate-y-1/2 rounded-full"
            style={{ background: n === 0 ? GOLD : "#9aa3d6" }}
            initial={{ left: "0%", opacity: 0 }}
            animate={n === 0 ? { left: "92%", opacity: 1 } : { left: ["0%", "48%", "48%"], opacity: [0, 1, 0] }}
            transition={{ duration: 1.6, delay: 0.4 + n * 0.45, repeat: Infinity, repeatDelay: 2.2 }}
          />
        ))}
        <span className="absolute left-1/2 top-0 h-full w-[3px] -translate-x-1/2 rounded bg-white/30" />
        <span className="absolute left-1/2 top-full mt-1 -translate-x-1/2 text-[12px] text-white/60">inbox PK</span>
        <span className="absolute right-0 top-1/2 -translate-y-1/2 text-[13px] font-semibold text-(--f-marigold)">1 student</span>
      </div>
      <p className="mt-6 text-[13.5px] text-white/70">Two duplicates ignored, and the webhook log in the admin shows it.</p>
    </div>
  );
}

/* ---------- (d) delivery state machine ---------- */

function Node({ x, y, label, tone = "plain" }: { x: number; y: number; label: string; tone?: "plain" | "good" | "held" | "bad" }) {
  const fill = { plain: "#fff", good: "#e3f1e8", held: "#fbefd2", bad: "#f8e4e2" }[tone];
  const stroke = { plain: INK, good: GREEN, held: GOLD, bad: RED }[tone];
  return (
    <g>
      <rect x={x} y={y} width="150" height="46" rx="23" fill={fill} stroke={stroke} strokeWidth="1.5" />
      <text x={x + 75} y={y + 29} textAnchor="middle" fontSize="15" fontWeight="600" fill={INK}>
        {label}
      </text>
    </g>
  );
}

function Edge({ d, label, lx, ly, tone = "ink", anchor = "middle" }: { d: string; label: string; lx: number; ly: number; tone?: "ink" | "gold" | "red" | "muted"; anchor?: "start" | "middle" | "end" }) {
  const c = { ink: INK, gold: GOLD, red: RED, muted: MUTED }[tone];
  const m = { ink: "ah", gold: "ah-gold", red: "ah-red", muted: "ah-muted" }[tone];
  return (
    <g>
      <path d={d} fill="none" stroke={c} strokeWidth="1.5" markerEnd={`url(#${m})`} />
      <text x={lx} y={ly} textAnchor={anchor} fontSize="12.5" fill={MUTED} style={halo}>
        {label}
      </text>
    </g>
  );
}

function Delivery() {
  return (
    <Two
      left={
        <svg viewBox="-100 0 920 290" className="w-full" role="img" aria-label="Delivery states: queued, held, sending, sent, delivered, with retry, fallback and dead">
          <Arrowheads />
          <Edge d="M170,53 H226" label="claim + lease" lx={198} ly={38} />
          <Edge d="M380,53 H436" label="accepted" lx={408} ly={38} />
          <Edge d="M590,53 H646" label="callback" lx={618} ly={38} />
          <Edge d="M70,78 V196" label="outside 08–20" lx={62} ly={140} tone="gold" anchor="end" />
          <Edge d="M120,198 V80" label="at 08:00" lx={128} ly={140} tone="gold" anchor="start" />
          <Edge d="M305,78 V196" label="timeout / 5xx" lx={313} ly={130} anchor="start" />
          <Edge d="M232,210 L168,78" label="backoff ×3" lx={176} ly={182} tone="muted" anchor="end" />
          <Edge d="M350,78 L480,198" label="permanent" lx={438} ly={128} tone="red" anchor="start" />
          <Edge d="M540,78 V196" label="bounced" lx={548} ly={150} tone="red" anchor="start" />
          <Edge d="M590,223 H646" label="none left" lx={618} ly={208} tone="red" />
          <Node x={20} y={30} label="queued" />
          <Node x={230} y={30} label="sending" />
          <Node x={440} y={30} label="sent" />
          <Node x={650} y={30} label="delivered" tone="good" />
          <Node x={20} y={200} label="held" tone="held" />
          <Node x={230} y={200} label="retry" />
          <Node x={440} y={200} label="next channel" />
          <Node x={650} y={200} label="dead" tone="bad" />
          <text x={725} y={272} textAnchor="middle" fontSize="12.5" fill={RED}>→ Needs attention</text>
        </svg>
      }
      right={
        <Aside>
          <Point title="The lease">Claiming sets sending, a 60-second lease and a random token. A crashed worker's lease expires and another tick takes over. A slow, zombie worker can't write its result without the token.</Point>
          <Point title="Transient vs permanent">Timeouts retry with jittered backoff. "Not on WhatsApp" doesn't retry three times: it falls straight to SMS.</Point>
          <Point title="Uncertain, not double">If a provider has no idempotency key, an expired lease becomes uncertain and a person checks. I choose no duplicate over no miss: the next reminder covers the gap.</Point>
        </Aside>
      }
    />
  );
}

/* ---------- (e) quiet hours ---------- */

function Quiet() {
  // Window shown: 16:00 today to 14:00 tomorrow (22 hours).
  const pos = (h: number) => `${((h - 16) / 22) * 100}%`;
  const events = [
    { h: 17.5, t: "17:30", l: "Paid. Form link sent at once.", tone: "ink" },
    { h: 21.5, t: "21:30", l: "Reminder 1 due. Held: quiet hours.", tone: "gold" },
    { h: 32, t: "08:00:00", l: "Released. Sent on the dot.", tone: "green" },
    { h: 36, t: "12:00", l: "Reminder 2: 4 hours after the actual send.", tone: "ink" },
  ];
  return (
    <div className="space-y-10">
      <div className="relative pt-24 pb-28">
        <div className="relative h-14 overflow-hidden rounded-2xl bg-[#fbf3df] ring-1 ring-(--f-line)">
          <div className="absolute inset-y-0 bg-(--f-night)" style={{ left: pos(20), width: `${(12 / 22) * 100}%` }} />
          <span className="absolute left-[calc(18.18%+14px)] top-1/2 -translate-y-1/2 text-[13px] text-white/70">quiet hours, 20:00 to 08:00 IST</span>
          <motion.span
            className="absolute inset-y-0 w-[3px] bg-(--f-marigold)"
            initial={{ left: "0%" }}
            animate={{ left: "100%" }}
            transition={{ duration: 6, ease: "linear", repeat: Infinity, repeatDelay: 1 }}
          />
        </div>
        {events.map((e, n) => (
          <motion.div
            key={e.t}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.3 + n * 0.3 }}
            className={`absolute w-[200px] -translate-x-1/2 text-center ${n % 2 ? "bottom-0" : "top-0"}`}
            style={{ left: pos(e.h) }}
          >
            <div className={`flex flex-col items-center ${n % 2 ? "" : "flex-col-reverse"}`}>
              <span className={`h-8 w-[2px] ${e.tone === "gold" ? "bg-(--f-marigold)" : e.tone === "green" ? "bg-(--f-green)" : "bg-(--f-ink)"}`} />
              <div>
                <p className={`display text-[22px] font-bold ${e.tone === "gold" ? "text-[#8a5d00]" : e.tone === "green" ? "text-(--f-green)" : ""}`}>{e.t}</p>
                <p className="text-[13.5px] leading-snug text-(--f-muted)">{e.l}</p>
              </div>
            </div>
          </motion.div>
        ))}
      </div>
      <div className="grid gap-6 md:grid-cols-3">
        <Point title="One pure function">nextAllowed(time) in Asia/Kolkata, whatever timezone the server runs in. Every message passes through it.</Point>
        <Point title="Checked twice">When a reminder is planned, and again at send time, so a slow queue can't leak a 20:01 message.</Point>
        <Point title="A business clock">All business time reads app_now(), so the admin can fast-forward and the real scheduler moves with it.</Point>
      </div>
    </div>
  );
}

/* ---------- (f) decisions ---------- */

function Decisions() {
  return (
    <div className="grid gap-6 lg:grid-cols-[1.15fr_1fr]">
      <div className="rounded-3xl bg-(--f-night) p-7 text-white">
        <div className="mb-5 flex items-center gap-2.5">
          <ShieldCheck className="text-(--f-marigold)" size={22} />
          <h2 className="display text-[24px] font-bold">Rules decide</h2>
        </div>
        <pre className="mb-6 overflow-x-auto rounded-xl bg-white/8 p-4 font-mono text-[13px] leading-relaxed text-white/90">
{`next = first question, in order,
       that is unanswered
       and whose showIf(answers) is true`}
        </pre>
        <ul className="space-y-3 text-[15px] text-white/80">
          <li>A condition may only point at an earlier question. That's checked when the admin saves, so contradictions are impossible by construction.</li>
          <li>The server rejects an answer to anything but the current question (409).</li>
          <li>Which question comes next, stage changes, reminders, and whether to message a child at all: always rules.</li>
        </ul>
      </div>
      <div className="rounded-3xl bg-white p-7 ring-1 ring-(--f-line)">
        <div className="mb-5 flex items-center gap-2.5">
          <Sparkles className="text-[#8a5d00]" size={22} />
          <h2 className="display text-[24px] font-bold">An LLM helps</h2>
        </div>
        <div className="mb-5 rounded-2xl bg-[#fbefd2] p-4">
          <p className="text-[15px] font-semibold">The mentor brief</p>
          <p className="mt-1 text-[14px] text-(--f-muted)">Summarise a student's free-text answers into one paragraph for the mentor.</p>
          <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-[13px] font-semibold">
            <UserCheck size={14} /> A person approves before anyone sees it
          </p>
        </div>
        <p className="text-[14.5px] leading-relaxed text-(--f-muted)">
          Later: tag free text into interest categories (low confidence goes to a human), and draft new questions for an admin to approve. Rules are auditable and can't hallucinate a contradiction.
        </p>
      </div>
    </div>
  );
}

/* ---------- (g) metrics ---------- */

function Metrics() {
  const rows = [
    ["Paid → form submitted", "p50 / p90 hours. The core funnel speed."],
    ["Form → first login", "p50 / p90 hours. Catches install friction."],
    ["Manual interventions per student", "Resends, calls, edits. The literal zero-touch number: it should trend to 0."],
    ["Form completions by reminder number", "Tunes how many reminders to send, with data, not opinion."],
    ["Delivery failure rate by channel", "Channel health, and how often fallback saves a send."],
    ["Needs-attention backlog age", "Are people keeping up with what the engine can't fix?"],
  ];
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_1.5fr]">
      <div className="rounded-3xl bg-(--f-night) p-8 text-white">
        <p className="text-[14px] text-(--f-marigold)">The north star</p>
        <p className="display mt-3 text-[40px] font-bold leading-[1.02]">% fully onboarded within 48 hours</p>
        <p className="mt-4 text-[15px] text-white/70">If this is high and manual interventions are low, zero-touch is working.</p>
      </div>
      <ul className="divide-y divide-(--f-line) rounded-3xl bg-white ring-1 ring-(--f-line)">
        {rows.map(([k, v]) => (
          <li key={k} className="grid gap-1 px-6 py-4 sm:grid-cols-[260px_1fr] sm:gap-6">
            <span className="text-[15.5px] font-semibold">{k}</span>
            <span className="text-[14.5px] text-(--f-muted)">{v}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------- (h) scale ---------- */

function Scale() {
  const rows = [
    ["The humans", "A CRO copied on every reminder drowns.", "A digest per window; sort Needs attention by severity × age."],
    ["WhatsApp tier limits", "A new business account can message only a limited number of people a day.", "Get verified early; fall back to SMS and email when capped."],
    ["The 08:00 herd", "Every held message is due in the same second.", "Spread over 08:00–08:30 by a hash of the enrollment; first links before reminders."],
    ["One process", "Sending competes with the API.", "Run the worker on its own machine. SKIP LOCKED already makes several workers safe."],
    ["Table growth", "Deliveries and events grow every day.", "Partition by month and archive."],
    ["Postgres polling", "One indexed query per tick.", "Last to break, well past 10,000. Then pg-boss, same table shape."],
  ];
  return (
    <div>
      <p className="mb-6 max-w-[760px] text-[16px] text-(--f-muted)">
        About 10,000 students in reminder stages × 2 recipients × 3 a day is roughly 60,000 messages a day, with about 20,000 due at 08:00.
      </p>
      <ol className="grid gap-3 md:grid-cols-2">
        {rows.map(([k, p, f], n) => (
          <motion.li
            key={k}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 + n * 0.08 }}
            className="flex gap-4 rounded-2xl bg-white p-5 ring-1 ring-(--f-line)"
          >
            <span className={`grid size-8 shrink-0 place-items-center rounded-full text-[14px] font-bold ${n === 0 ? "bg-(--f-marigold)" : "bg-(--f-paper)"}`}>{n + 1}</span>
            <div>
              <h3 className="text-[16px] font-semibold">{k}</h3>
              <p className="mt-1 text-[14px] text-(--f-muted)">{p}</p>
              <p className="mt-1.5 text-[14px]">
                <span className="text-(--f-muted)">Fix: </span>
                {f}
              </p>
            </div>
          </motion.li>
        ))}
      </ol>
    </div>
  );
}

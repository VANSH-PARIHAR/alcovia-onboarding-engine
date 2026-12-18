import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowUpRight, Check, FileText, LayoutDashboard, Smartphone } from "lucide-react";
import "./fonts";

const STAGES = [
  {
    name: "Awaiting form",
    trigger: "A Razorpay payment or a CRO-granted trial",
    sends: "A secure form link to the parent, then reminders every 4 hours",
  },
  {
    name: "Awaiting app login",
    trigger: "The parent submits the form",
    sends: "The app link to the student and the parent, then reminders",
  },
  {
    name: "In-app onboarding",
    trigger: "The student's first sign-in in the app",
    sends: "Adaptive questions, one at a time, decided by the server",
  },
  {
    name: "Active",
    trigger: "The last question is answered",
    sends: "A daily study-log nudge; three missed days and the CRO steps in",
  },
];

const DEMO = [
  { t: "Open the admin, press Simulate payment and keep the Happy path scenario.", d: "The student appears in Awaiting form, and the form link shows in the Outbox." },
  { t: "Press Jump to 21:30 IST.", d: "Reminder 1 falls due at 21:30, inside quiet hours, so it is held with the reason shown, not sent." },
  { t: "Press Jump to next scheduled action.", d: "The clock lands on 08:00:00 the next morning and the held reminder goes out." },
  { t: "Open the form link from the Outbox and submit it.", d: "The stage moves to Awaiting app login and the app link is queued." },
  { t: "Open the app link, sign in, and answer the questions.", d: "First sign-in moves the student to In-app onboarding; the last answer to Active." },
  { t: "Press Same webhook ×3.", d: "Three identical deliveries make one student. The webhook log shows two duplicates ignored." },
  { t: "Press Simulate payment again and pick the Not on WhatsApp scenario.", d: "WhatsApp refuses the number, so the link falls back to SMS. Wrong number lands in Needs attention." },
];

export default function Landing() {
  return (
    <div className="fam min-h-dvh bg-(--f-paper)">
      <div className="mx-auto max-w-[1180px] px-6 sm:px-10">
        <header className="flex items-center justify-between py-6">
          <span className="display text-[24px] font-bold">
            alcovia<span className="text-(--f-marigold)">.</span>
          </span>
          <nav className="flex items-center gap-5 text-[14.5px] font-medium">
            <a href="#demo" className="hidden text-(--f-muted) hover:text-(--f-ink) sm:inline">
              Demo steps
            </a>
            <Link to="/how-it-works" className="hidden text-(--f-muted) hover:text-(--f-ink) sm:inline">
              How it works
            </Link>
            <Link to="/admin" className="rounded-lg bg-(--f-ink) px-4 py-2 text-white hover:bg-[#262e44]">
              Open the admin
            </Link>
          </nav>
        </header>

        <section className="pb-14 pt-10 sm:pt-16">
          <p className="mb-5 text-[15px] text-(--f-muted)">Zero-touch onboarding engine, running locally</p>
          <h1 className="display max-w-[900px] text-[44px] font-bold leading-[0.98] sm:text-[72px]">
            From payment to an active student, with nobody chasing.
          </h1>
          <p className="mt-6 max-w-[620px] text-[18px] leading-relaxed text-(--f-muted)">
            A payment starts it. The engine sends the form, reminds only between 08:00 and 20:00 IST, ships the app, and runs the first questions. Every step
            is a row in Postgres, so the admin shows exactly what is happening.
          </p>
        </section>

        <StageRail />

        <section className="mt-16 grid gap-4 lg:grid-cols-[1.35fr_1fr]">
          <Link
            to="/admin"
            className="group relative flex min-h-[300px] flex-col overflow-hidden rounded-[22px] bg-(--f-night) p-8 text-white"
          >
            <DayStripMini />
            <LayoutDashboard size={26} className="text-(--f-marigold)" aria-hidden />
            <h2 className="display mt-auto text-[34px] font-bold leading-tight">Admin panel</h2>
            <p className="mt-2 max-w-[440px] text-[15.5px] leading-relaxed text-white/70">
              The pipeline, every student's timeline, the outbox, needs attention, settings and the question editor. The demo bar on top fast-forwards the
              business clock.
            </p>
            <span className="mt-6 inline-flex items-center gap-1.5 text-[15px] font-semibold text-(--f-marigold)">
              Open the admin <ArrowUpRight size={17} className="transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
            </span>
          </Link>
          <div className="grid gap-4">
            <EntryCard
              icon={<FileText size={22} aria-hidden />}
              title="Parent form"
              body="Each family gets a private, single-use link that expires in 7 days. Open one from the form-link message in the admin's Outbox."
            />
            <EntryCard
              icon={<Smartphone size={22} aria-hidden />}
              title="Student app"
              body="A mock of the Android app in a phone frame. Open it from the app-link message in the Outbox, after the parent submits the form."
              to="/student"
              cta="See the app"
            />
          </div>
        </section>

        <Link
          to="/how-it-works"
          className="mt-4 flex items-center justify-between rounded-[22px] bg-(--f-surface) px-7 py-5 ring-1 ring-(--f-line) transition hover:ring-(--f-ink)"
        >
          <span>
            <span className="display block text-[22px] font-bold">How it works</span>
            <span className="text-[14.5px] text-(--f-muted)">The architecture, no-duplicate guarantees, quiet hours and what breaks at 10,000, in eight diagrams.</span>
          </span>
          <ArrowUpRight size={20} className="shrink-0" />
        </Link>

        <Demo />

        <footer className="border-t border-(--f-line) py-8 text-[13.5px] leading-relaxed text-(--f-muted)">
          WhatsApp, SMS and email are mocked: the Outbox shows exactly what would have been sent. Admin sign-in is mocked. All times are Asia/Kolkata.
        </footer>
      </div>
    </div>
  );
}

function StageRail() {
  return (
    <section aria-label="The four onboarding stages" className="relative">
      {/* the rail */}
      <div className="absolute left-0 right-0 top-[11px] hidden h-[2px] bg-(--f-line) md:block" aria-hidden>
        <motion.div
          className="h-full bg-(--f-ink)"
          initial={{ width: "0%" }}
          animate={{ width: "100%" }}
          transition={{ duration: 2.4, ease: [0.45, 0, 0.2, 1], delay: 0.3 }}
        />
        <motion.span
          className="absolute -top-[5px] size-3 rounded-full bg-(--f-marigold) ring-4 ring-(--f-paper)"
          initial={{ left: "0%" }}
          animate={{ left: "calc(100% - 12px)" }}
          transition={{ duration: 2.4, ease: [0.45, 0, 0.2, 1], delay: 0.3 }}
        />
      </div>
      <ol className="grid gap-8 md:grid-cols-4 md:gap-6">
        {STAGES.map((s, i) => (
          <motion.li
            key={s.name}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.35 + i * 0.55, duration: 0.4 }}
            className="relative border-l-2 border-(--f-line) pl-5 md:border-l-0 md:pl-0"
          >
            <span
              className={`mb-5 hidden size-6 place-items-center rounded-full text-[12px] font-bold md:grid ${
                i === 3 ? "bg-(--f-marigold) text-(--f-ink)" : "bg-(--f-ink) text-white"
              }`}
            >
              {i === 3 ? <Check size={13} strokeWidth={3} /> : i + 1}
            </span>
            <h3 className="display text-[24px] font-bold leading-tight">{s.name}</h3>
            <p className="mt-3 text-[14px] leading-snug">
              <span className="text-(--f-muted)">Starts when: </span>
              {s.trigger}
            </p>
            <p className="mt-2 text-[14px] leading-snug">
              <span className="text-(--f-muted)">Engine does: </span>
              {s.sends}
            </p>
          </motion.li>
        ))}
      </ol>
    </section>
  );
}

function DayStripMini() {
  // 24h band: night (outside 08:00–20:00 IST) in deep blue, the day in warm light, and a held message parked at the 08:00 gate.
  return (
    <div className="pointer-events-none absolute right-8 top-8 hidden w-[44%] sm:block" aria-hidden>
      <div className="daystrip relative h-2.5 rounded-full ring-1 ring-white/15">
        <span className="absolute left-[33.333%] top-1/2 h-5 w-[2px] -translate-y-1/2 bg-(--f-marigold)" />
        <span className="absolute left-[89.5%] top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white" />
      </div>
      <div className="mt-2 flex justify-between text-[11.5px] text-white/50">
        <span>00:00</span>
        <span className="text-(--f-marigold)">08:00 gate</span>
        <span>21:30 now</span>
      </div>
    </div>
  );
}

function EntryCard({ icon, title, body, to, cta }: { icon: React.ReactNode; title: string; body: string; to?: string; cta?: string }) {
  const inner = (
    <>
      <div className="flex items-center gap-3">
        <span className="grid size-10 place-items-center rounded-xl bg-(--f-paper)">{icon}</span>
        <h2 className="display text-[22px] font-bold">{title}</h2>
      </div>
      <p className="mt-3 text-[14.5px] leading-relaxed text-(--f-muted)">{body}</p>
      {to && (
        <span className="mt-4 inline-flex items-center gap-1 text-[14.5px] font-semibold">
          {cta} <ArrowUpRight size={16} />
        </span>
      )}
    </>
  );
  const cls = "block rounded-[22px] bg-(--f-surface) p-6 ring-1 ring-(--f-line)";
  return to ? (
    <Link to={to} className={`${cls} transition hover:ring-(--f-ink)`}>
      {inner}
    </Link>
  ) : (
    <div className={cls}>{inner}</div>
  );
}

function Demo() {
  const [done, setDone] = useState<number[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("alcovia.demo") ?? "[]");
    } catch {
      return [];
    }
  });
  useEffect(() => localStorage.setItem("alcovia.demo", JSON.stringify(done)), [done]);

  return (
    <section id="demo" className="my-20 grid gap-10 lg:grid-cols-[1fr_1.6fr]">
      <div>
        <h2 className="display text-[36px] font-bold leading-[1.05]">Run the 3-minute demo</h2>
        <p className="mt-4 max-w-[380px] text-[15.5px] leading-relaxed text-(--f-muted)">
          Each step uses the demo bar at the top of the admin. Tick them off as you go; this list remembers where you are.
        </p>
        {done.length > 0 && (
          <button className="mt-4 text-[14px] font-medium underline underline-offset-4" onClick={() => setDone([])}>
            Start the list again
          </button>
        )}
      </div>
      <ol className="divide-y divide-(--f-line) rounded-[22px] bg-(--f-surface) ring-1 ring-(--f-line)">
        {DEMO.map((s, i) => {
          const on = done.includes(i);
          return (
            <li key={i}>
              <label className="flex cursor-pointer gap-4 p-5">
                <input
                  type="checkbox"
                  className="peer sr-only"
                  checked={on}
                  onChange={() => setDone((d) => (on ? d.filter((x) => x !== i) : [...d, i]))}
                />
                <span
                  className={`mt-0.5 grid size-7 shrink-0 place-items-center rounded-full text-[13px] font-bold transition peer-focus-visible:ring-3 peer-focus-visible:ring-(--f-marigold) ${
                    on ? "bg-(--f-green) text-white" : "bg-(--f-paper) text-(--f-ink)"
                  }`}
                >
                  {on ? <Check size={15} strokeWidth={3} /> : i + 1}
                </span>
                <span>
                  <span className={`block text-[15.5px] font-semibold leading-snug ${on ? "text-(--f-muted) line-through decoration-1" : ""}`}>{s.t}</span>
                  <span className="mt-1 block text-[14px] leading-snug text-(--f-muted)">{s.d}</span>
                </span>
              </label>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

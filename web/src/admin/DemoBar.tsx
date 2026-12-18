import clsx from "clsx";
import { AnimatePresence, animate, motion, useMotionValue, useMotionValueEvent, useTransform } from "framer-motion";
import { CreditCard, FastForward, Moon, Repeat2, SkipForward, Sun, UserPlus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, refreshAll, ApiError } from "../lib/adminApi";
import { duration, istDay, istRelative, istTime, offsetLabel, useToast } from "../ui";
import { useAdmin } from "./shared";
import { randomFamily } from "./Modals";

const IST_MS = 330 * 60000;
/** minutes since the Unix epoch, on the IST wall clock (so mod 1440 = IST minute of day) */
const istEpochMin = (iso: string | number) => ((typeof iso === "number" ? iso : Date.parse(iso)) + IST_MS) / 60000;
const pct = (min: number) => `${((((min % 1440) + 1440) % 1440) / 1440) * 100}%`;
const fmtClock = (epochMin: number) => {
  const m = ((epochMin % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60), mm = Math.floor(m % 60), s = Math.floor((m * 60) % 60);
  return [h, mm, s].map((x) => String(x).padStart(2, "0")).join(":");
};

const DAY_START = 8 * 60, DAY_END = 20 * 60;

export default function DemoBar() {
  const { clock, overview, setClock, openTrial, openPayment } = useAdmin();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [gliding, setGliding] = useState(false);

  // Business time ticks between polls: real elapsed time since the last ClockInfo.
  const base = useRef<{ at: number; nowMin: number } | null>(null);
  const pos = useMotionValue(0); // IST epoch minutes, drives both marker and digits
  const [digits, setDigits] = useState("--:--:--");
  useMotionValueEvent(pos, "change", (v) => setDigits(fmtClock(v)));
  const left = useTransform(pos, (v) => pct(v));
  const glide = useRef(false);

  const ctl = useRef<{ stop: () => void } | null>(null);
  useEffect(() => () => ctl.current?.stop(), []);
  useEffect(() => {
    if (!clock) return;
    const target = istEpochMin(clock.now);
    const prev = base.current;
    base.current = { at: Date.now(), nowMin: target };
    if (!prev) { pos.set(target); return; }
    const expected = prev.nowMin + (Date.now() - prev.at) / 60000;
    const jump = target - expected;
    if (Math.abs(jump) < 2) return; // ordinary drift: the ticker handles it (and a running glide keeps going)
    // A jump: glide forward through the day (wrapping past midnight), at most one lap.
    let from = glide.current ? pos.get() : expected;
    if (target - from > 1440) from = target - 1440;
    ctl.current?.stop();
    glide.current = true;
    setGliding(true);
    pos.set(from);
    ctl.current = animate(pos, target, {
      duration: Math.min(2.2, 0.6 + Math.abs(target - from) / 900),
      ease: [0.22, 1, 0.36, 1],
      onComplete: () => {
        glide.current = false;
        setGliding(false);
      },
    });
  }, [clock?.now]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const t = setInterval(() => {
      if (glide.current || !base.current) return;
      pos.set(base.current.nowMin + (Date.now() - base.current.at) / 60000);
    }, 250);
    return () => clearInterval(t);
  }, [pos]);

  const minuteOfDay = ((pos.get() % 1440) + 1440) % 1440;
  const night = minuteOfDay < DAY_START || minuteOfDay >= DAY_END;
  const held = overview?.heldNow ?? 0;
  const worker = overview?.worker;
  const lastTickAgo = worker?.lastTickAt ? (Date.now() - Date.parse(worker.lastTickAt)) / 1000 : null;
  const workerOk = worker?.alive ?? false;

  async function run(key: string, fn: () => Promise<unknown>, done?: (r: unknown) => string | null) {
    setBusy(key);
    try {
      const r = await fn();
      if (r && typeof r === "object" && "now" in r && "offsetSeconds" in r) setClock(r as never);
      const msg = done?.(r);
      if (msg) toast({ tone: "ok", text: msg });
      refreshAll();
    } catch (e) {
      toast({ tone: "error", text: "That didn't work", detail: e instanceof ApiError ? e.message : String(e) });
    } finally {
      setBusy(null);
    }
  }

  const next = clock?.nextScheduledAction ?? null;

  return (
    <div className="sticky top-0 z-40 bg-night text-white [--tw-ring-color:#FFD166]" style={{ ["--color-info" as string]: "#FFD166" }}>
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-8 gap-y-3 px-5 pt-3 pb-2.5">
        {/* clock */}
        <div className="min-w-[230px]">
          <div className="flex items-baseline gap-2">
            <span className={clsx("font-display text-[34px] font-semibold leading-none tnum transition-colors duration-300", gliding ? "text-marigold-soft" : "text-white")} aria-live="off">
              {digits}
            </span>
            <span className="text-[13px] font-medium text-night-text">IST</span>
          </div>
          <div className="mt-1 flex items-center gap-2 text-[12.5px] text-night-text">
            <span>{clock ? istDay(clock.now) : "…"}</span>
            {clock && clock.offsetSeconds !== 0 && (
              <span className="rounded bg-marigold/15 px-1.5 py-px font-semibold text-marigold-soft tnum" title="How far the business clock is ahead of real time">
                simulated {offsetLabel(clock.offsetSeconds)}
              </span>
            )}
          </div>
        </div>

        {/* day strip */}
        <div className="min-w-[280px] flex-1 max-w-[640px]">
          <div className="mb-1.5 flex items-center justify-between text-[12px] text-night-text">
            <span className="inline-flex items-center gap-1.5">
              {night ? <Moon size={13} className="text-marigold-soft" /> : <Sun size={13} className="text-marigold-soft" />}
              {night ? "Quiet hours: messages wait for 08:00" : "Sending window open until 20:00"}
            </span>
            {next && clock && <span className="max-w-[55%] truncate tnum" title={next.label}>Next: {istRelative(next.at, clock.now)}<span className="text-night-text/70">, {next.label.replace(/\s·\s.*$/, "").replace(/_/g, " ").replace(/^Send /, "")}</span></span>}
          </div>
          <div className="relative h-[18px] rounded-[5px] bg-night-3" role="img" aria-label={`Day strip. Now ${digits} IST. ${held} messages held until 08:00.`}>
            {/* day band */}
            <div className="absolute inset-y-0 rounded-[3px] bg-gradient-to-r from-[#6e5f30] via-[#8f7a3a] to-[#6e5f30] opacity-90" style={{ left: pct(DAY_START), width: `${((DAY_END - DAY_START) / 1440) * 100}%` }} />
            {/* hour ticks */}
            {Array.from({ length: 23 }, (_, i) => i + 1).map((h) => (
              <div key={h} className={clsx("absolute bottom-0 w-px", h % 6 === 0 ? "h-2 bg-white/35" : "h-1 bg-white/15")} style={{ left: `${(h / 24) * 100}%` }} />
            ))}
            {/* 08:00 gate */}
            <div className="absolute -top-1 -bottom-1 w-[3px] -ml-[1.5px] rounded-full bg-marigold" style={{ left: pct(DAY_START) }} />
            <AnimatePresence>
              {held > 0 && (
                <motion.div
                  key="held"
                  initial={{ scale: 0, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 1.8, opacity: 0 }}
                  transition={{ type: "spring", stiffness: 500, damping: 24 }}
                  className="absolute top-[calc(100%+3px)] z-10 -ml-[30px] flex h-[20px] min-w-[60px] items-center justify-center rounded-full bg-marigold px-2 text-[11.5px] font-bold text-ink shadow-[0_0_0_4px_rgba(224,162,26,.25)]"
                  style={{ left: pct(DAY_START) }}
                  title={`${held} message${held === 1 ? "" : "s"} held for quiet hours, releasing at 08:00 IST`}
                >
                  <motion.span key={held} initial={{ y: -6, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="tnum">08:00 · {held} held</motion.span>
                </motion.div>
              )}
            </AnimatePresence>
            {/* now marker */}
            <motion.div className="absolute -top-[5px] -bottom-[5px] w-[5px] -ml-[2.5px] rounded-full bg-white shadow-[0_0_0_3px_rgba(255,255,255,.18),0_0_18px_rgba(255,255,255,.55)]" style={{ left }} />
          </div>
          <div className="relative mt-1 h-4 text-[11px] text-night-text/80 tnum">
            {[0, 8, 12, 20].map((h) => (
              <span key={h} className={clsx("absolute -translate-x-1/2", (h === 8 || h === 20) && "font-semibold text-marigold-soft", h === 8 && held > 0 && "invisible")} style={{ left: `${(h / 24) * 100}%`, transform: h === 0 ? "none" : undefined }}>
                {String(h).padStart(2, "0")}:00
              </span>
            ))}
            <span className="absolute right-0">24:00</span>
          </div>
        </div>

        {/* worker */}
        <div className="flex items-center gap-2 text-[12.5px] text-night-text" title={worker?.lastTickAt ? `Last tick ${istTime(worker.lastTickAt)} IST` : "No tick yet"}>
          <span className={clsx("h-2 w-2 rounded-full", workerOk ? "bg-[#5fd39a] beat" : "bg-signal-bg")} />
          <span>
            {overview ? (workerOk ? "Worker running" : "Worker stopped") : "Connecting…"}
            {lastTickAgo != null && <span className="block text-[11px] text-night-text/70 tnum">ticked {duration(Math.max(0, lastTickAgo))} ago</span>}
          </span>
        </div>
      </div>

      {/* controls */}
      <div className="border-t border-white/8">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-2 px-5 py-2">
          <button className="btn btn-night btn-sm" onClick={openPayment}><CreditCard size={14} /> Simulate payment</button>
          <button
            className="btn btn-night btn-sm"
            disabled={busy !== null}
            title="Sends one Razorpay webhook three times. Only one family should appear."
            onClick={() => run("dup", () => api.demoPayment({ ...randomFamily(), times: 3 }), (r) => {
              const res = (r as { results?: Array<{ duplicate: boolean }> }).results ?? [];
              const dups = res.filter((x) => x.duplicate).length;
              return `Same webhook sent ${res.length || 3} times: 1 enrollment, ${dups} duplicate${dups === 1 ? "" : "s"} ignored`;
            })}
          >
            <Repeat2 size={14} /> Same webhook ×3
          </button>
          <button className="btn btn-night btn-sm" onClick={openTrial}><UserPlus size={14} /> Grant trial</button>
          <span className="mx-1 h-5 w-px bg-white/15" />
          <button className="btn btn-night btn-sm tnum" disabled={busy !== null} onClick={() => run("1h", () => api.advance(60), () => "Clock moved forward 1 hour")}><FastForward size={14} /> +1h</button>
          <button className="btn btn-night btn-sm tnum" disabled={busy !== null} onClick={() => run("4h", () => api.advance(240), () => "Clock moved forward 4 hours")}><FastForward size={14} /> +4h</button>
          <button className="btn btn-night btn-sm tnum" disabled={busy !== null} onClick={() => run("2130", () => api.jumpIst("21:30"), () => "Clock moved to 21:30 IST, inside quiet hours")}><Moon size={14} /> Jump to 21:30 IST</button>
          <button
            className="btn btn-gold btn-sm"
            disabled={busy !== null}
            onClick={() => run("next", () => api.jumpNext(), (r) => {
              const c = r as { now?: string; jumpedTo?: string | null };
              return c?.now ? `Jumped to ${istTime(c.now)} IST, the next scheduled action` : "Nothing is scheduled";
            })}
          >
            <SkipForward size={14} /> Jump to next scheduled action
          </button>
          {busy && <span className="ml-1 text-[12px] text-night-text">Working…</span>}
        </div>
      </div>
    </div>
  );
}

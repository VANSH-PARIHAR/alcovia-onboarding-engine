import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, BatteryFull, BookOpenCheck, Check, ChevronDown, Loader2, Signal, Sparkles, Wifi } from "lucide-react";
import "../landing/fonts";
import {
  ApiError,
  answerQuestion,
  answerText,
  getMe,
  getOnboarding,
  logStudy,
  studentLogin,
  type Answer,
  type OnboardingState,
  type Question,
} from "../lib/publicApi";

type Phase = "boot" | "nolink" | "badlink" | "signin" | "questions" | "celebrate" | "home" | "error";

const sessionKey = (t: string) => `alcovia.session.${t}`;

export default function StudentApp() {
  const [params] = useSearchParams();
  const apkToken = params.get("t") ?? "";
  const [phase, setPhase] = useState<Phase>("boot");
  const [session, setSession] = useState<string | null>(null);
  const [firstName, setFirstName] = useState("");
  const [ob, setOb] = useState<OnboardingState | null>(null);
  const [answeredNow, setAnsweredNow] = useState(false);

  // Resume an existing session on reload, so a refresh doesn't look like a second "first login".
  useEffect(() => {
    if (!apkToken) return setPhase("nolink");
    const saved = sessionStorage.getItem(sessionKey(apkToken));
    if (!saved) return setPhase("signin");
    enter(saved).catch(() => {
      sessionStorage.removeItem(sessionKey(apkToken));
      setPhase("signin");
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apkToken]);

  async function enter(s: string) {
    const me = await getMe(s);
    setSession(s);
    setFirstName(me.firstName);
    if (me.onboardingDone) {
      const o = await getOnboarding(s).catch(() => null);
      setOb(o);
      setPhase("home");
      return;
    }
    const o = await getOnboarding(s);
    setOb(o);
    setPhase(o.done ? "home" : "questions");
  }

  async function signIn() {
    try {
      const r = await studentLogin(apkToken);
      sessionStorage.setItem(sessionKey(apkToken), r.sessionToken);
      setFirstName(r.student.firstName);
      await enter(r.sessionToken);
    } catch (e) {
      setPhase(e instanceof ApiError && e.status < 500 ? "badlink" : "error");
    }
  }

  function onState(next: OnboardingState) {
    setOb(next);
    setAnsweredNow(true);
    if (next.done) setPhase("celebrate");
  }

  const step = phase === "signin" || phase === "boot" ? 0 : phase === "questions" ? 1 : phase === "celebrate" ? 2 : phase === "home" ? 3 : -1;

  return (
    <div className="fam min-h-dvh bg-(--f-paper) min-[900px]:grid min-[900px]:place-items-center min-[900px]:py-5">
      <div className="min-[900px]:flex min-[900px]:items-center min-[900px]:gap-14">
        <div className="phone">
          <StatusBar />
          <div className="phone-scroll relative flex flex-col">
            <AnimatePresence mode="wait">
              <motion.div
                key={phase}
                className="flex flex-1 flex-col"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.25 }}
              >
                {phase === "boot" && <Center><Loader2 className="animate-spin text-white/60" /></Center>}
                {phase === "nolink" && <NoLink />}
                {phase === "badlink" && (
                  <Message title="This app link isn't valid">
                    Open the app from the newest link in your WhatsApp or SMS. If it still doesn't work, reply to that message and your Alcovia contact will help.
                  </Message>
                )}
                {phase === "error" && (
                  <Message title="Can't reach Alcovia">
                    Check your internet connection, then try again.
                    <button className="mt-6 block font-semibold text-(--f-marigold) underline underline-offset-4" onClick={() => location.reload()}>
                      Try again
                    </button>
                  </Message>
                )}
                {phase === "signin" && <SignIn onSignIn={signIn} />}
                {phase === "questions" && session && ob && <Questions session={session} name={firstName} state={ob} onState={onState} onConflict={setOb} />}
                {phase === "celebrate" && <Celebrate name={firstName} onNext={() => setPhase("home")} />}
                {phase === "home" && session && <Home session={session} name={firstName} ob={ob} fresh={answeredNow} />}
              </motion.div>
            </AnimatePresence>
          </div>
          <div className="mx-auto mb-2 mt-1 hidden h-1 w-28 rounded-full bg-white/35 min-[900px]:block" aria-hidden />
        </div>

        <SideNotes step={step} />
      </div>
    </div>
  );
}

/* ---------------- phone chrome ---------------- */

function StatusBar() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(id);
  }, []);
  const time = now.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });
  return (
    <div className="flex h-11 shrink-0 items-center justify-between px-7 pt-1 text-[13px] font-semibold text-white/90">
      <span>{time}</span>
      <span className="flex items-center gap-1.5" aria-hidden>
        <Signal size={14} />
        <Wifi size={14} />
        <BatteryFull size={17} />
      </span>
    </div>
  );
}

function Center({ children }: { children: ReactNode }) {
  return <div className="grid flex-1 place-items-center">{children}</div>;
}

function Brand() {
  return (
    <span className="display text-[19px] font-bold text-white">
      alcovia<span className="text-(--f-marigold)">.</span>
    </span>
  );
}

function Message({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col px-7 pb-10 pt-8">
      <Brand />
      <h1 className="display mt-auto text-[30px] font-bold leading-[1.08]">{title}</h1>
      <div className="mt-4 text-[15.5px] leading-relaxed text-white/70">{children}</div>
    </div>
  );
}

function NoLink() {
  return (
    <Message title="Open Alcovia from your link">
      This app opens from the link in the WhatsApp or SMS we sent after your parent filled in the form.
      <span className="mt-4 block rounded-2xl bg-white/8 p-4 text-[13.5px] text-white/60">
        For the demo: in the admin, open the Outbox, find an "apk_link" message and open its link. It looks like /student?t=…
      </span>
    </Message>
  );
}

/* ---------------- sign in ---------------- */

function SignIn({ onSignIn }: { onSignIn: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="relative flex flex-1 flex-col overflow-hidden px-7 pb-9 pt-6">
      <Orbits />
      <Brand />
      <div className="relative mt-auto">
        <h1 className="display text-[40px] font-bold leading-[1.0]">
          Ahead of
          <br />
          the curve
          <br />
          starts here.
        </h1>
        <p className="mt-4 max-w-[290px] text-[15.5px] leading-relaxed text-white/70">
          Sign in, answer a few questions, and your mentors will know where you want to go.
        </p>
        <button
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await onSignIn();
            setBusy(false);
          }}
          className="mt-8 flex h-14 w-full items-center justify-center gap-3 rounded-2xl bg-white text-[16px] font-semibold text-[#1f1f1f] transition active:scale-[0.98] disabled:opacity-80"
        >
          {busy ? <Loader2 size={20} className="animate-spin" /> : <GoogleG />}
          {busy ? "Signing in…" : "Sign in with Google"}
        </button>
        <p className="mt-4 text-center text-[12.5px] leading-snug text-white/45">
          Demo: Google sign-in is mocked. This first sign-in is how Alcovia knows the app is installed.
        </p>
      </div>
    </div>
  );
}

function Orbits() {
  // Two slow rings: the one ambient motion in the app.
  return (
    <div className="pointer-events-none absolute -right-28 top-10 size-[340px]" aria-hidden>
      <motion.div
        className="absolute inset-0 rounded-full border border-white/12"
        animate={{ rotate: 360 }}
        transition={{ duration: 40, repeat: Infinity, ease: "linear" }}
      >
        <span className="absolute left-1/2 top-0 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-(--f-marigold)" />
      </motion.div>
      <motion.div
        className="absolute inset-12 rounded-full border border-white/10"
        animate={{ rotate: -360 }}
        transition={{ duration: 28, repeat: Infinity, ease: "linear" }}
      >
        <span className="absolute bottom-0 left-1/2 size-2 -translate-x-1/2 translate-y-1/2 rounded-full bg-white/70" />
      </motion.div>
      <div className="absolute inset-[38%] rounded-full bg-white/6" />
    </div>
  );
}

function GoogleG() {
  return (
    <svg viewBox="0 0 48 48" className="size-5" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

/* ---------------- questions ---------------- */

const labelCache = new Map<string, string>(); // "questionId:value" → label, for the answered history

function Questions({
  session,
  name,
  state,
  onState,
  onConflict,
}: {
  session: string;
  name: string;
  state: OnboardingState;
  onState: (s: OnboardingState) => void;
  onConflict: (s: OnboardingState) => void;
}) {
  const q = state.question;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [showHistory, setShowHistory] = useState(false);
  const pct = state.progress.total ? Math.round((state.progress.answered / state.progress.total) * 100) : 0;

  if (q) q.options?.forEach((o) => labelCache.set(`${q.id}:${o.value}`, o.label));

  async function submit(answer: Answer) {
    if (!q) return;
    setBusy(true);
    setErr("");
    try {
      onState(await answerQuestion(session, q.id, answer));
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        // The server decides the next question; if we're out of date, take its view.
        onConflict(await getOnboarding(session));
      } else if (e instanceof ApiError && e.status === 401) {
        setErr("You've been signed out. Open the app from your link again to carry on.");
      } else setErr("That didn't save. Check your connection and tap again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-1 flex-col px-6 pb-6 pt-3">
      <div className="mb-6 flex items-center justify-between">
        <Brand />
        <span className="text-[13px] text-white/55">
          {state.progress.answered} of {state.progress.total} answered
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-white/12" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Progress">
        <motion.div className="h-full rounded-full bg-(--f-marigold)" initial={false} animate={{ width: `${Math.max(pct, 4)}%` }} transition={{ type: "spring", stiffness: 120, damping: 20 }} />
      </div>

      <div className="relative flex-1 pt-9">
        <AnimatePresence mode="wait" initial={false}>
          {q && (
            <motion.div
              key={q.id}
              initial={{ opacity: 0, x: 40 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -40 }}
              transition={{ duration: 0.32, ease: [0.2, 0.7, 0.2, 1] }}
            >
              {state.progress.answered === 0 && <p className="mb-3 text-[14px] text-(--f-marigold)">Hey {name}, quick ones first.</p>}
              <h1 className="display text-[28px] font-bold leading-[1.1]">{q.prompt}</h1>
              {q.help && <p className="mt-3 text-[14.5px] leading-snug text-white/60">{q.help}</p>}
              <div className="mt-7">
                <QuestionInput q={q} busy={busy} onSubmit={submit} />
              </div>
              {err && (
                <p role="alert" className="mt-4 text-[14px] text-[#ffb4ab]">
                  {err}
                </p>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {state.answered.length > 0 && (
        <div className="mt-6 rounded-2xl bg-white/6">
          <button
            className="flex w-full items-center justify-between px-4 py-3 text-[13.5px] font-medium text-white/75"
            aria-expanded={showHistory}
            onClick={() => setShowHistory((v) => !v)}
          >
            Your answers so far
            <ChevronDown size={16} className={`transition ${showHistory ? "rotate-180" : ""}`} />
          </button>
          <AnimatePresence initial={false}>
            {showHistory && (
              <motion.ul
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className="overflow-hidden px-4"
              >
                {state.answered.map((a) => (
                  <li key={a.questionId} className="border-t border-white/8 py-2.5 text-[13px]">
                    <span className="block text-white/50">{a.prompt}</span>
                    <span className="font-medium text-white">{labelFor(a.questionId, a.answer)}</span>
                  </li>
                ))}
              </motion.ul>
            )}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}

function labelFor(qid: string, answer: unknown): string {
  const one = (v: unknown) => labelCache.get(`${qid}:${String(v)}`) ?? String(v);
  return Array.isArray(answer) ? answer.map(one).join(", ") : answer == null ? "" : one(answer) || answerText(answer);
}

function QuestionInput({ q, busy, onSubmit }: { q: Question; busy: boolean; onSubmit: (a: Answer) => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [multi, setMulti] = useState<string[]>([]);
  const [text, setText] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (q.type === "text") inputRef.current?.focus();
  }, [q.type]);

  const optBase =
    "flex min-h-14 w-full items-center justify-between rounded-2xl px-5 py-3 text-left text-[16px] font-medium ring-1 transition active:scale-[0.99] disabled:cursor-wait";

  if (q.type === "single") {
    return (
      <div className="space-y-2.5">
        {(q.options ?? []).map((o, i) => {
          const on = picked === o.value;
          return (
            <motion.button
              key={o.value}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.06 * i + 0.1 }}
              disabled={busy}
              onClick={() => {
                setPicked(o.value);
                setTimeout(() => onSubmit(o.value), 180);
              }}
              className={`${optBase} ${on ? "bg-(--f-marigold) text-(--f-ink) ring-(--f-marigold)" : "bg-white/6 text-white ring-white/15 hover:bg-white/10"}`}
            >
              {o.label}
              {on && <Check size={19} strokeWidth={2.6} />}
            </motion.button>
          );
        })}
      </div>
    );
  }

  if (q.type === "multi") {
    return (
      <div>
        <div className="flex flex-wrap gap-2">
          {(q.options ?? []).map((o) => {
            const on = multi.includes(o.value);
            return (
              <button
                key={o.value}
                aria-pressed={on}
                onClick={() => setMulti((xs) => (on ? xs.filter((x) => x !== o.value) : [...xs, o.value]))}
                className={`inline-flex h-11 items-center gap-1.5 rounded-full px-4 text-[15px] font-medium ring-1 transition ${
                  on ? "bg-(--f-marigold) text-(--f-ink) ring-(--f-marigold)" : "bg-white/6 text-white ring-white/15 hover:bg-white/10"
                }`}
              >
                {on && <Check size={15} strokeWidth={2.6} />}
                {o.label}
              </button>
            );
          })}
        </div>
        <ContinueButton disabled={busy || multi.length === 0} busy={busy} onClick={() => onSubmit(multi)}>
          {multi.length ? `Continue with ${multi.length}` : "Pick at least one"}
        </ContinueButton>
      </div>
    );
  }

  if (q.type === "scale") {
    const opts = q.options?.length
      ? q.options
      : [1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: String(n) }));
    return (
      <div>
        <div className="grid grid-cols-5 gap-2">
          {opts.map((o) => {
            const on = picked === o.value;
            return (
              <button
                key={o.value}
                disabled={busy}
                aria-pressed={on}
                onClick={() => {
                  setPicked(o.value);
                  const n = Number(o.value);
                  setTimeout(() => onSubmit(Number.isFinite(n) ? n : o.value), 180);
                }}
                className={`display aspect-square rounded-2xl text-[22px] font-bold ring-1 transition active:scale-95 ${
                  on ? "bg-(--f-marigold) text-(--f-ink) ring-(--f-marigold)" : "bg-white/6 text-white ring-white/15 hover:bg-white/10"
                }`}
              >
                {o.label}
              </button>
            );
          })}
        </div>
        {!q.options?.length && (
          <div className="mt-3 flex justify-between text-[12.5px] text-white/50">
            <span>Not at all</span>
            <span>Completely</span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div>
      <textarea
        ref={inputRef}
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={280}
        rows={4}
        placeholder="Type anything. There are no wrong answers."
        className="w-full resize-none rounded-2xl bg-white/6 p-4 text-[16px] text-white ring-1 ring-white/15 outline-none placeholder:text-white/35 focus:ring-2 focus:ring-(--f-marigold)"
      />
      <ContinueButton disabled={busy || !text.trim()} busy={busy} onClick={() => onSubmit(text.trim())}>
        Continue
      </ContinueButton>
    </div>
  );
}

function ContinueButton({ disabled, busy, onClick, children }: { disabled: boolean; busy: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      disabled={disabled}
      onClick={onClick}
      className="mt-6 flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-white text-[16px] font-semibold text-(--f-ink) transition active:scale-[0.99] disabled:bg-white/15 disabled:text-white/50"
    >
      {busy && <Loader2 size={18} className="animate-spin" />}
      {children}
    </button>
  );
}

/* ---------------- celebration ---------------- */

function Celebrate({ name, onNext }: { name: string; onNext: () => void }) {
  const bits = useMemo(
    () =>
      Array.from({ length: 26 }, (_, i) => {
        const angle = (i / 26) * Math.PI * 2 + Math.random() * 0.3;
        const dist = 110 + Math.random() * 90;
        return {
          x: Math.cos(angle) * dist,
          y: Math.sin(angle) * dist,
          size: 6 + Math.random() * 8,
          color: ["#E0A21A", "#ffffff", "#F2C76B", "#9fb0ff"][i % 4],
          round: i % 3 !== 0,
          delay: Math.random() * 0.15,
        };
      }),
    [],
  );
  return (
    <div className="flex flex-1 flex-col items-center px-7 pb-9 pt-6 text-center">
      <div className="self-start">
        <Brand />
      </div>
      <div className="relative mt-16 grid size-28 place-items-center">
        {bits.map((b, i) => (
          <motion.span
            key={i}
            className="absolute"
            style={{ width: b.size, height: b.size, background: b.color, borderRadius: b.round ? "50%" : 2 }}
            initial={{ x: 0, y: 0, opacity: 1, scale: 0.4, rotate: 0 }}
            animate={{ x: b.x, y: b.y, opacity: 0, scale: 1, rotate: 180 }}
            transition={{ duration: 1.3, delay: 0.25 + b.delay, ease: [0.1, 0.7, 0.3, 1] }}
            aria-hidden
          />
        ))}
        <motion.div
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          transition={{ type: "spring", stiffness: 220, damping: 13 }}
          className="grid size-28 place-items-center rounded-full bg-(--f-marigold) text-(--f-ink)"
        >
          <Sparkles size={44} strokeWidth={2.2} />
        </motion.div>
      </div>
      <motion.h1
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.45 }}
        className="display mt-12 text-[38px] font-bold leading-[1.02]"
      >
        You're in, {name}.
      </motion.h1>
      <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.65 }} className="mt-4 max-w-[280px] text-[15.5px] leading-relaxed text-white/70">
        Your mentors will read your answers before your first session.
      </motion.p>
      <motion.button
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.85 }}
        onClick={onNext}
        className="mt-auto flex h-14 w-full items-center justify-center rounded-2xl bg-white text-[16px] font-semibold text-(--f-ink) active:scale-[0.99]"
      >
        Go to my home
      </motion.button>
    </div>
  );
}

/* ---------------- home (Stage 6) ---------------- */

function Home({ session, name, ob, fresh }: { session: string; name: string; ob: OnboardingState | null; fresh: boolean }) {
  const [note, setNote] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  const hour = Number(new Date().toLocaleString("en-IN", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" }));
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const today = new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Kolkata" });
  const tags = (ob?.answered ?? []).flatMap((a) => (Array.isArray(a.answer) ? a.answer.map((v) => labelFor(a.questionId, v)) : [labelFor(a.questionId, a.answer)])).filter((t) => t && t.length < 32 && !/^\d+$/.test(t));

  return (
    <div className="flex flex-1 flex-col px-6 pb-6 pt-3">
      <div className="mb-8 flex items-center justify-between">
        <Brand />
        <span className="grid size-9 place-items-center rounded-full bg-(--f-marigold) text-[15px] font-bold text-(--f-ink)">{name.slice(0, 1)}</span>
      </div>
      <p className="text-[14px] text-white/55">{today}</p>
      <h1 className="display mt-1 text-[32px] font-bold leading-[1.05]">
        {greeting}, {name}.
      </h1>
      {fresh && <p className="mt-2 text-[14.5px] text-white/65">Your onboarding is complete.</p>}

      <div className="mt-7 rounded-3xl bg-white p-5 text-(--f-ink)">
        <div className="mb-3 flex items-center gap-2.5">
          <span className="grid size-9 place-items-center rounded-xl bg-[#fbefd2]">
            <BookOpenCheck size={19} className="text-[#8a5d00]" />
          </span>
          <div>
            <h2 className="text-[16px] font-semibold leading-tight">Today's study</h2>
            <p className="text-[12.5px] text-(--f-muted)">Log it before 7 pm. Your mentor sees it.</p>
          </div>
        </div>
        <AnimatePresence mode="wait" initial={false}>
          {state === "done" ? (
            <motion.div key="done" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} className="flex items-center gap-3 rounded-2xl bg-[#e3f1e8] p-4">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-(--f-green) text-white">
                <Check size={19} strokeWidth={3} />
              </span>
              <p className="text-[14.5px] font-medium text-[#1f4f34]">Logged for today. See you tomorrow.</p>
            </motion.div>
          ) : (
            <motion.div key="form" exit={{ opacity: 0 }}>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={2}
                maxLength={200}
                placeholder="What did you work on? (optional)"
                className="w-full resize-none rounded-2xl bg-(--f-paper) p-3.5 text-[15px] outline-none focus:ring-2 focus:ring-(--f-ink)"
              />
              <button
                disabled={state === "busy"}
                onClick={async () => {
                  setState("busy");
                  try {
                    await logStudy(session, note.trim() || undefined);
                    setState("done");
                  } catch {
                    setState("error");
                  }
                }}
                className="mt-3 flex h-13 w-full items-center justify-center gap-2 rounded-2xl bg-(--f-ink) text-[15.5px] font-semibold text-white active:scale-[0.99] disabled:opacity-60"
              >
                {state === "busy" && <Loader2 size={18} className="animate-spin" />}
                Log today's study
              </button>
              {state === "error" && (
                <p role="alert" className="mt-2 text-[13px] text-(--f-red)">
                  That didn't save. Tap again in a moment.
                </p>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {fresh && tags.length > 0 && (
        <div className="mt-6">
          <h2 className="mb-3 text-[14px] font-medium text-white/60">What you told us</h2>
          <ul className="flex flex-wrap gap-2">
            {tags.slice(0, 10).map((t, i) => (
              <li key={`${t}-${i}`} className="rounded-full bg-white/8 px-3.5 py-1.5 text-[13.5px] text-white/85">
                {t}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/* ---------------- reviewer notes beside the phone (desktop only) ---------------- */

function SideNotes({ step }: { step: number }) {
  const notes = [
    {
      title: "Sign in is the install signal",
      body: "A sideloaded APK can't report that it was installed. So the app's first authenticated call, POST /api/student/login, is the signal: it records the first login and moves the student to In-app onboarding.",
    },
    {
      title: "The server picks every question",
      body: "Each answer goes to the server, which returns the next question from the published tree. Branches may only depend on earlier answers, so the app can never show a question that contradicts one.",
    },
    {
      title: "The last answer makes them active",
      body: "When no eligible questions are left, the server marks onboarding done and moves the student to Active, in the same transaction.",
    },
    {
      title: "Daily study log (Stage 6)",
      body: "No log by 19:00 IST: a nudge to the student. Still missing next morning: the parent. Three missed days: the CRO gets a task.",
    },
  ];
  return (
    <aside className="hidden w-[340px] min-[900px]:block">
      <p className="mb-1 text-[13px] font-medium text-(--f-muted)">Student app, a mock of the Android app</p>
      <h2 className="display mb-6 text-[26px] font-bold leading-tight">What's happening on this screen</h2>
      <ol className="space-y-2">
        {notes.map((n, i) => {
          const on = i === step;
          return (
            <li
              key={n.title}
              className={`rounded-2xl p-4 transition ${on ? "bg-white ring-1 ring-(--f-line)" : "opacity-55"}`}
              aria-current={on ? "step" : undefined}
            >
              <div className="flex items-center gap-2.5">
                <span
                  className={`grid size-6 shrink-0 place-items-center rounded-full text-[12px] font-bold ${
                    i < step ? "bg-(--f-green) text-white" : on ? "bg-(--f-marigold) text-(--f-ink)" : "bg-(--f-line) text-(--f-muted)"
                  }`}
                >
                  {i < step ? <Check size={13} strokeWidth={3} /> : i + 1}
                </span>
                <h3 className="text-[15px] font-semibold">{n.title}</h3>
              </div>
              {on && <p className="mt-2 pl-8.5 text-[14px] leading-relaxed text-(--f-muted)">{n.body}</p>}
            </li>
          );
        })}
      </ol>
      <Link to="/admin" className="mt-6 inline-flex items-center gap-1.5 text-[14px] font-semibold underline underline-offset-4">
        <ArrowLeft size={15} /> Watch the stage change in the admin
      </Link>
    </aside>
  );
}

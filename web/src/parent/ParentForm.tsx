import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useParams } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Clock, Link2Off, Lock, MailCheck, ShieldCheck, Smartphone, Loader2 } from "lucide-react";
import "../landing/fonts";
import { ApiError, getForm, resendForm, submitForm, type FormInfo } from "../lib/publicApi";

const INTERESTS = [
  { value: "coding", label: "Coding & robotics" },
  { value: "science", label: "Science" },
  { value: "maths", label: "Maths & olympiads" },
  { value: "sport", label: "Sport" },
  { value: "music", label: "Music" },
  { value: "art", label: "Art & design" },
  { value: "debate", label: "Debate & speaking" },
  { value: "writing", label: "Writing" },
  { value: "business", label: "Business & startups" },
  { value: "impact", label: "Social impact" },
];

type View = "loading" | "form" | "submitted" | "expired" | "resent" | "used" | "invalid" | "error";

export default function ParentForm() {
  const { token = "" } = useParams();
  const [info, setInfo] = useState<FormInfo | null>(null);
  const [view, setView] = useState<View>("loading");
  const [sentToStudent, setSentToStudent] = useState(false);

  useEffect(() => {
    let live = true;
    getForm(token)
      .then((r) => {
        if (!live) return;
        setInfo(r);
        setView(r.status === "valid" ? "form" : r.status);
      })
      .catch((e) => live && setView(e instanceof ApiError && e.status === 404 ? "invalid" : "error"));
    return () => {
      live = false;
    };
  }, [token]);

  const name = info?.studentFirstName ?? "your child";

  return (
    <div className="fam min-h-dvh bg-(--f-paper)">
      <div className="mx-auto flex min-h-dvh w-full max-w-[460px] flex-col px-5 pb-10 pt-6 sm:pt-12">
        <header className="mb-8 flex items-center justify-between">
          <Wordmark />
          <span className="inline-flex items-center gap-1.5 text-[13px] text-(--f-muted)">
            <Lock size={13} aria-hidden /> Private link for your family
          </span>
        </header>

        <AnimatePresence mode="wait">
          <motion.main
            key={view}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.28, ease: [0.2, 0.7, 0.2, 1] }}
            className="flex-1"
          >
            {view === "loading" && <Loading />}
            {view === "form" && (
              <FormBody
                token={token}
                name={name}
                onDone={(toStudent) => {
                  setSentToStudent(toStudent);
                  setView("submitted");
                }}
                onGone={(s) => setView(s)}
              />
            )}
            {view === "submitted" && <Submitted name={name} toStudent={sentToStudent} />}
            {view === "expired" && <Expired token={token} onSent={() => setView("resent")} />}
            {view === "resent" && (
              <Notice icon={<MailCheck size={26} />} tone="good" title="A new link is on its way">
                <p>It goes only to the phone number and email we already have for you.</p>
                <p>We send messages between 8 am and 8 pm, so if it is late in the evening it will arrive in the morning.</p>
              </Notice>
            )}
            {view === "used" && (
              <Notice icon={<Check size={26} />} tone="good" title="This form has already been sent">
                <p>Nothing more is needed from you. The app link has gone to {name}.</p>
                <p>If something needs changing, reply to our message and your Alcovia contact will help.</p>
              </Notice>
            )}
            {view === "invalid" && (
              <Notice icon={<Link2Off size={26} />} tone="warn" title="This link doesn't work">
                <p>It may have been copied only in part. Please open the link straight from our message or email.</p>
                <p>Still stuck? Reply to that message and your Alcovia contact will send a fresh one.</p>
              </Notice>
            )}
            {view === "error" && (
              <Notice icon={<Link2Off size={26} />} tone="warn" title="We couldn't load your form">
                <p>Check your internet connection and try again.</p>
                <button className="mt-2 font-semibold underline underline-offset-4" onClick={() => location.reload()}>
                  Try again
                </button>
              </Notice>
            )}
          </motion.main>
        </AnimatePresence>

        <footer className="mt-10 flex items-start gap-2 text-[12.5px] leading-relaxed text-(--f-muted)">
          <ShieldCheck size={15} className="mt-0.5 shrink-0" aria-hidden />
          <span>
            Alcovia uses these details only to set up your child's account and to reach your family about the program. We never share them.
          </span>
        </footer>
      </div>
    </div>
  );
}

function Wordmark({ light = false }: { light?: boolean }) {
  return (
    <span className={`display text-[22px] font-bold ${light ? "text-white" : "text-(--f-ink)"}`}>
      alcovia<span className="text-(--f-marigold)">.</span>
    </span>
  );
}

function Loading() {
  return (
    <div aria-busy className="space-y-4">
      <div className="h-9 w-3/4 animate-pulse rounded-lg bg-white/70" />
      <div className="h-4 w-full animate-pulse rounded bg-white/70" />
      <div className="h-4 w-5/6 animate-pulse rounded bg-white/70" />
      <div className="mt-8 h-64 animate-pulse rounded-2xl bg-white/70" />
    </div>
  );
}

function Notice({ icon, title, tone, children }: { icon: ReactNode; title: string; tone: "good" | "warn"; children: ReactNode }) {
  return (
    <div className="rounded-3xl bg-(--f-surface) p-7 ring-1 ring-(--f-line)">
      <div
        className={`mb-5 grid size-12 place-items-center rounded-full ${
          tone === "good" ? "bg-[#e3f1e8] text-(--f-green)" : "bg-[#fbefd2] text-[#8a5d00]"
        }`}
      >
        {icon}
      </div>
      <h1 className="display mb-3 text-[28px] font-bold leading-[1.1]">{title}</h1>
      <div className="space-y-3 text-[15.5px] leading-relaxed text-(--f-muted)">{children}</div>
    </div>
  );
}

function Expired({ token, onSent }: { token: string; onSent: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <Notice icon={<Clock size={26} />} tone="warn" title="This link has expired">
      <p>To keep your family's details safe, each link works for 7 days.</p>
      <p>We can send a new one to the phone number and email we already have for you. Nothing is shown or changed from an old link.</p>
      <button
        className="mt-3 inline-flex h-13 w-full items-center justify-center gap-2 rounded-2xl bg-(--f-ink) px-5 text-[16px] font-semibold text-white transition active:scale-[0.99] disabled:opacity-60"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setErr("");
          try {
            await resendForm(token);
            onSent();
          } catch {
            setErr("We couldn't send a new link just now. Please try again in a minute.");
            setBusy(false);
          }
        }}
      >
        {busy && <Loader2 size={18} className="animate-spin" />}
        Send me a new link
      </button>
      {err && (
        <p role="alert" className="text-[14px] text-(--f-red)">
          {err}
        </p>
      )}
    </Notice>
  );
}

type Errors = Partial<Record<"school" | "city" | "phone" | "consent" | "examPrep" | "form", string>>;

function FormBody({
  token,
  name,
  onDone,
  onGone,
}: {
  token: string;
  name: string;
  onDone: (toStudent: boolean) => void;
  onGone: (v: "expired" | "used" | "invalid") => void;
}) {
  const [school, setSchool] = useState("");
  const [city, setCity] = useState("Gurugram");
  const [phone, setPhone] = useState("");
  const [examPrep, setExamPrep] = useState<boolean | null>(null);
  const [interests, setInterests] = useState<string[]>([]);
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);

  const digits = phone.replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "");

  function validate(): Errors {
    const e: Errors = {};
    if (!school.trim()) e.school = `Enter the name of ${name}'s school.`;
    if (!city.trim()) e.city = "Enter the city you live in.";
    if (digits && !/^[6-9]\d{9}$/.test(digits)) e.phone = "Enter a 10-digit mobile number, for example 98765 43210, or leave it empty.";
    if (examPrep === null) e.examPrep = `Choose yes or no.`;
    if (!consent) e.consent = "Tick this box so we can set up the account.";
    return e;
  }

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) {
      document.querySelector<HTMLElement>("[aria-invalid='true']")?.focus();
      return;
    }
    setBusy(true);
    try {
      await submitForm(token, {
        studentPhone: digits ? `+91${digits}` : undefined,
        school: school.trim(),
        city: city.trim(),
        examPrep: examPrep === true,
        interests,
        consent: true,
      });
      onDone(Boolean(digits));
    } catch (err) {
      if (err instanceof ApiError && (err.status === 410 || err.status === 409 || err.status === 404)) {
        const r = await getForm(token).catch(() => null);
        if (r && r.status !== "valid") return onGone(r.status);
      }
      setErrors({ form: "We couldn't send the form. Check your connection and try again; your answers are still here." });
      setBusy(false);
    }
  }

  return (
    <>
      <h1 className="display mb-3 text-[34px] font-bold leading-[1.05] sm:text-[38px]">
        Let's set up {name}'s place at Alcovia
      </h1>
      <p className="mb-8 text-[16px] leading-relaxed text-(--f-muted)">
        A few details so we can send {name} the app and match the right mentors. It takes about 2 minutes.
      </p>

      <form onSubmit={submit} noValidate className="space-y-6 rounded-3xl bg-(--f-surface) p-5 ring-1 ring-(--f-line) sm:p-7">
        <Field id="school" label={`${name}'s school`} error={errors.school}>
          <input
            id="school"
            className={inputCls(errors.school)}
            value={school}
            onChange={(e) => setSchool(e.target.value)}
            placeholder="e.g. The Shri Ram School, Aravali"
            autoComplete="organization"
            aria-invalid={!!errors.school}
            aria-describedby={errors.school ? "school-err" : undefined}
          />
        </Field>

        <Field id="city" label="City" error={errors.city}>
          <input
            id="city"
            className={inputCls(errors.city)}
            value={city}
            onChange={(e) => setCity(e.target.value)}
            autoComplete="address-level2"
            aria-invalid={!!errors.city}
            aria-describedby={errors.city ? "city-err" : undefined}
          />
        </Field>

        <Field
          id="phone"
          label={`${name}'s mobile number`}
          optional
          hint={`We send the Alcovia app here. Leave it empty if ${name} doesn't have a phone; we'll send it to you.`}
          error={errors.phone}
        >
          <div className={`flex items-stretch overflow-hidden rounded-xl ring-1 ${errors.phone ? "ring-(--f-red)" : "ring-(--f-line)"} focus-within:ring-2 focus-within:ring-(--f-ink)`}>
            <span className="grid place-items-center border-r border-(--f-line) bg-(--f-paper) px-3 text-[15px] font-medium text-(--f-muted)">+91</span>
            <input
              id="phone"
              type="tel"
              inputMode="numeric"
              className="h-12 w-full bg-transparent px-3 text-[16px] outline-none"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="98765 43210"
              autoComplete="off"
              aria-invalid={!!errors.phone}
              aria-describedby={`phone-hint${errors.phone ? " phone-err" : ""}`}
            />
          </div>
        </Field>

        <fieldset>
          <legend className="mb-2 text-[15px] font-semibold">Is {name} preparing for a competitive exam?</legend>
          <p className="mb-3 text-[13.5px] text-(--f-muted)">JEE, NEET, olympiads, or similar.</p>
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-invalid={!!errors.examPrep}>
            {[
              { v: true, l: "Yes" },
              { v: false, l: "Not yet" },
            ].map((o) => (
              <button
                key={o.l}
                type="button"
                role="radio"
                aria-checked={examPrep === o.v}
                onClick={() => setExamPrep(o.v)}
                className={`h-12 rounded-xl text-[15.5px] font-semibold ring-1 transition ${
                  examPrep === o.v ? "bg-(--f-ink) text-white ring-(--f-ink)" : "bg-white ring-(--f-line) hover:ring-(--f-ink)"
                }`}
              >
                {o.l}
              </button>
            ))}
          </div>
          {errors.examPrep && <Err id="examPrep-err">{errors.examPrep}</Err>}
        </fieldset>

        <fieldset>
          <legend className="mb-1 text-[15px] font-semibold">What does {name} enjoy?</legend>
          <p className="mb-3 text-[13.5px] text-(--f-muted)">Pick any that fit. Mentors use this for the first conversation.</p>
          <div className="flex flex-wrap gap-2">
            {INTERESTS.map((i) => {
              const on = interests.includes(i.value);
              return (
                <button
                  key={i.value}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setInterests((xs) => (on ? xs.filter((x) => x !== i.value) : [...xs, i.value]))}
                  className={`inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-[14.5px] font-medium ring-1 transition ${
                    on ? "bg-[#fbefd2] text-(--f-ink) ring-(--f-marigold)" : "bg-white text-(--f-ink) ring-(--f-line) hover:ring-(--f-ink)"
                  }`}
                >
                  {on && <Check size={15} strokeWidth={2.6} aria-hidden />}
                  {i.label}
                </button>
              );
            })}
          </div>
        </fieldset>

        <div>
          <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-(--f-paper) p-4">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              className="mt-0.5 size-5 shrink-0 accent-(--f-ink)"
              aria-invalid={!!errors.consent}
              aria-describedby={errors.consent ? "consent-err" : undefined}
            />
            <span className="text-[14.5px] leading-snug">
              I'm {name}'s parent or guardian, and Alcovia may message {name} and me about the program.
            </span>
          </label>
          {errors.consent && <Err id="consent-err">{errors.consent}</Err>}
        </div>

        {errors.form && (
          <p role="alert" className="rounded-xl bg-[#f8e4e2] p-3 text-[14px] text-(--f-red)">
            {errors.form}
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          className="inline-flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-(--f-ink) text-[16.5px] font-semibold text-white transition hover:bg-[#262e44] active:scale-[0.99] disabled:opacity-60"
        >
          {busy ? <Loader2 size={19} className="animate-spin" aria-hidden /> : <Smartphone size={19} aria-hidden />}
          {busy ? "Sending…" : `Send ${name} the app`}
        </button>
      </form>
    </>
  );
}

function inputCls(err?: string) {
  return `h-12 w-full rounded-xl bg-white px-3.5 text-[16px] ring-1 outline-none transition focus:ring-2 focus:ring-(--f-ink) ${
    err ? "ring-(--f-red)" : "ring-(--f-line)"
  }`;
}

function Field({
  id,
  label,
  hint,
  optional,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  optional?: boolean;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-2 flex items-baseline gap-2 text-[15px] font-semibold">
        {label}
        {optional && <span className="text-[13px] font-normal text-(--f-muted)">optional</span>}
      </label>
      {children}
      {hint && (
        <p id={`${id}-hint`} className="mt-2 text-[13.5px] leading-snug text-(--f-muted)">
          {hint}
        </p>
      )}
      {error && <Err id={`${id}-err`}>{error}</Err>}
    </div>
  );
}

function Err({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="mt-2 text-[13.5px] font-medium text-(--f-red)">
      {children}
    </p>
  );
}

function Submitted({ name, toStudent }: { name: string; toStudent: boolean }) {
  const steps = [
    `${name} taps the link and installs the Alcovia app.`,
    `${name} signs in with Google.`,
    `${name} answers a few questions about what excites them. About 5 minutes.`,
  ];
  return (
    <div className="rounded-3xl bg-(--f-surface) p-7 ring-1 ring-(--f-line)">
      <motion.div
        initial={{ scale: 0.4, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: "spring", stiffness: 260, damping: 16, delay: 0.1 }}
        className="mb-6 grid size-16 place-items-center rounded-full bg-(--f-marigold) text-(--f-ink)"
      >
        <motion.svg viewBox="0 0 24 24" className="size-8" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <motion.path d="M5 12.5l4.5 4.5L19 7.5" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ delay: 0.35, duration: 0.45 }} />
        </motion.svg>
      </motion.div>
      <h1 className="display mb-3 text-[30px] font-bold leading-[1.08]">
        {toStudent ? `The app link is on its way to ${name}'s phone` : `The app link is on its way to you`}
      </h1>
      <p className="mb-6 text-[15.5px] leading-relaxed text-(--f-muted)">
        {toStudent
          ? "We've sent you a copy too."
          : `Check your messages, then pass the link to ${name}.`}{" "}
        We only send messages between 8 am and 8 pm, so late in the evening it will arrive in the morning.
      </p>
      <h2 className="mb-3 text-[15px] font-semibold">What happens next</h2>
      <ol className="space-y-3">
        {steps.map((s, i) => (
          <motion.li
            key={s}
            initial={{ opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.55 + i * 0.12 }}
            className="flex gap-3 text-[15px] leading-snug"
          >
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-(--f-paper) text-[13px] font-bold">{i + 1}</span>
            <span className="pt-1">{s}</span>
          </motion.li>
        ))}
      </ol>
      <p className="mt-7 text-[13.5px] text-(--f-muted)">Thank you. You can close this page.</p>
    </div>
  );
}

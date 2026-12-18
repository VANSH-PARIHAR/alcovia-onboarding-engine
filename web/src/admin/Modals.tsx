import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, ApiError, newRequestId, refreshAll, usePoll } from "../lib/adminApi";
import { Modal, useToast } from "../ui";

const FIRST = ["Aarav", "Vihaan", "Anaya", "Diya", "Reyansh", "Kiara", "Advait", "Myra", "Ishaan", "Saanvi", "Kabir", "Aadhya", "Arjun", "Navya"];
const LAST = ["Mehta", "Sharma", "Kapoor", "Iyer", "Bansal", "Reddy", "Malhotra", "Chawla", "Nair", "Gupta", "Bhatia", "Sethi"];
const PARENT = ["Ritu", "Anil", "Neha", "Sanjay", "Pooja", "Vikram", "Kavita", "Rahul", "Meera", "Amit"];
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const digits = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join("");

export type Family = { studentName: string; grade: number; parentName: string; parentPhone: string; parentEmail: string; studentPhone?: string };

/** A plausible Gurugram family. `kind` picks one of the mock provider's deterministic failure rules. */
export function randomFamily(kind: Scenario = "normal"): Family {
  const last = pick(LAST), parent = pick(PARENT);
  let phone = "+9198" + digits(8);
  if (phone.endsWith("0000") || phone.endsWith("1111")) phone = phone.slice(0, -1) + "7";
  if (kind === "invalid") phone = phone.slice(0, -4) + "0000";
  if (kind === "no_whatsapp") phone = phone.slice(0, -4) + "1111";
  const email = `${parent.toLowerCase()}.${last.toLowerCase()}${kind === "bounce" ? "+bounce" : ""}@example.com`;
  return { studentName: `${pick(FIRST)} ${last}`, grade: 6 + Math.floor(Math.random() * 5), parentName: `${parent} ${last}`, parentPhone: phone, parentEmail: email };
}

type Scenario = "normal" | "no_whatsapp" | "invalid" | "bounce";
const SCENARIOS: Array<{ k: Scenario; label: string; hint: string }> = [
  { k: "normal", label: "Happy path", hint: "Every channel works." },
  { k: "no_whatsapp", label: "Not on WhatsApp", hint: "Phone ends in 1111. WhatsApp refuses, so it falls back to SMS." },
  { k: "invalid", label: "Wrong number", hint: "Phone ends in 0000. Every phone channel refuses, so it lands in Needs attention." },
  { k: "bounce", label: "Email bounces", hint: "The email is accepted, then bounces a moment later." },
];

function FamilyFields({ f, set, showStudentPhone }: { f: Family; set: (f: Family) => void; showStudentPhone?: boolean }) {
  const field = (k: keyof Family, label: string, type = "text") => (
    <label className="block">
      <span className="label">{label}</span>
      <input
        className="input w-full"
        type={type}
        required={k !== "studentPhone"}
        value={(f[k] as string | number | undefined) ?? ""}
        min={type === "number" ? 5 : undefined}
        max={type === "number" ? 12 : undefined}
        onChange={(e) => set({ ...f, [k]: type === "number" ? Number(e.target.value) : e.target.value })}
      />
    </label>
  );
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_90px]">
      {field("studentName", "Student name")}
      {field("grade", "Grade", "number")}
      <div className="sm:col-span-2">{field("parentName", "Parent name")}</div>
      {field("parentPhone", "Parent phone", "tel")}
      <div />
      <div className="sm:col-span-2">{field("parentEmail", "Parent email", "email")}</div>
      {showStudentPhone && <div className="sm:col-span-2">{field("studentPhone", "Student phone (optional)", "tel")}</div>}
    </div>
  );
}

export function PaymentModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const nav = useNavigate();
  const [scenario, setScenario] = useState<Scenario>("normal");
  const [f, setF] = useState<Family>(() => randomFamily());
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setF(randomFamily(scenario)); }, [open, scenario]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api.demoPayment({ ...f, times: 1 });
      toast({ tone: "ok", text: `Payment received for ${f.studentName}`, detail: "Onboarding link queued to the parent." });
      refreshAll();
      onClose();
      if (r?.enrollmentId) nav(`/admin/students/${r.enrollmentId}`);
    } catch (err) {
      toast({ tone: "error", text: "Payment wasn't simulated", detail: err instanceof ApiError ? err.message : String(err) });
    } finally { setBusy(false); }
  }

  async function forged() {
    setBusy(true);
    try {
      const r = await api.demoPayment({ ...f, times: 1, badSignature: true });
      const st = r?.results?.[0]?.status;
      toast({ tone: "ok", text: `Forged webhook rejected${st ? ` (${st})` : ""}`, detail: "No family was created. It's logged in Needs attention and on the Overview." });
      refreshAll();
      onClose();
    } catch (err) {
      toast({ tone: "error", text: "Forged webhook wasn't sent", detail: err instanceof ApiError ? err.message : String(err) });
    } finally { setBusy(false); }
  }

  return (
    <Modal open={open} onClose={onClose} title="Simulate a Razorpay payment">
      <p className="mb-4 text-[13px] text-ink-2">Signs a real <code>payment.captured</code> webhook and posts it to our own endpoint, exactly as Razorpay would.</p>
      <fieldset className="mb-4">
        <legend className="label">What should happen to the messages?</legend>
        <div className="grid grid-cols-2 gap-2">
          {SCENARIOS.map((s) => (
            <button type="button" key={s.k} aria-pressed={scenario === s.k} onClick={() => setScenario(s.k)}
              className={`rounded-lg border px-3 py-2 text-left text-[13px] transition-colors ${scenario === s.k ? "border-ink bg-ink text-white" : "border-line bg-surface hover:border-ink"}`}>
              <div className="font-semibold">{s.label}</div>
              <div className={`text-[12px] ${scenario === s.k ? "text-white/75" : "text-ink-3"}`}>{s.hint}</div>
            </button>
          ))}
        </div>
      </fieldset>
      <form onSubmit={submit}>
        <FamilyFields f={f} set={setF} />
        <div className="mt-5 flex items-center justify-between gap-3">
          <span className="flex gap-2">
            <button type="button" className="btn btn-sm" onClick={() => setF(randomFamily(scenario))}>Another family</button>
            <button type="button" className="btn btn-sm btn-danger" disabled={busy} onClick={forged} title="Signs the webhook with the wrong secret. It must be rejected and show in Needs attention.">Send forged webhook</button>
          </span>
          <button className="btn btn-primary" disabled={busy}>{busy ? "Sending webhook…" : "Simulate payment"}</button>
        </div>
      </form>
    </Modal>
  );
}

export function TrialModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const nav = useNavigate();
  const [f, setF] = useState<Family>(() => randomFamily());
  const [croId, setCroId] = useState("");
  const [requestId, setRequestId] = useState(newRequestId);
  const [busy, setBusy] = useState(false);
  const staff = usePoll(() => api.staff(), [open], 60000);
  // One requestId per opening of the form: a double click can't create two trials.
  useEffect(() => { if (open) { setRequestId(newRequestId()); setF(randomFamily()); } }, [open]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api.grantTrial({ ...f, studentPhone: f.studentPhone || undefined, croId: croId || undefined, requestId });
      toast({ tone: "ok", text: r.duplicate ? `Trial already granted to ${f.studentName}` : `Trial granted to ${f.studentName}`, detail: r.duplicate ? "Same request seen twice; nothing new was created." : "Onboarding link queued to the parent." });
      refreshAll();
      onClose();
      if (r?.enrollmentId) nav(`/admin/students/${r.enrollmentId}`);
    } catch (err) {
      toast({ tone: "error", text: "Trial wasn't granted", detail: err instanceof ApiError ? err.message : String(err) });
    } finally { setBusy(false); }
  }

  return (
    <Modal open={open} onClose={onClose} title="Grant a trial">
      <p className="mb-4 text-[13px] text-ink-2">For families who haven't paid. They get the same onboarding as a paid enrollment.</p>
      <form onSubmit={submit}>
        <FamilyFields f={f} set={setF} showStudentPhone />
        <label className="mt-3 block">
          <span className="label">CRO</span>
          <select className="input w-full" value={croId} onChange={(e) => setCroId(e.target.value)}>
            <option value="">Assign automatically</option>
            {(staff.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <div className="mt-5 flex items-center justify-between gap-3">
          <span className="hint">Request <code className="text-[11px]">{requestId.slice(0, 8)}</code>: a double click is safe.</span>
          <button className="btn btn-primary" disabled={busy}>{busy ? "Granting…" : "Grant trial"}</button>
        </div>
      </form>
    </Modal>
  );
}

/** Fix a wrong phone or bounced email; the server re-sends the current stage's link. */
export function FixContactModal({ open, onClose, enrollmentId, name }: { open: boolean; onClose: () => void; enrollmentId: string | null; name?: string }) {
  const toast = useToast();
  const [initial, setInitial] = useState<{ parentPhone: string; parentEmail: string; studentPhone: string } | null>(null);
  const [f, setF] = useState({ parentPhone: "", parentEmail: "", studentPhone: "" });
  const [requestId, setRequestId] = useState(newRequestId);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [who, setWho] = useState(name ?? "");

  useEffect(() => {
    if (!open || !enrollmentId) return;
    setRequestId(newRequestId()); setErrors([]); setInitial(null);
    api.student(enrollmentId).then((d) => {
      const v = { parentPhone: d.parent.phone ?? "", parentEmail: d.parent.email ?? "", studentPhone: d.student.phone ?? "" };
      setInitial(v); setF(v); setWho(String(d.student.name ?? name ?? ""));
    }).catch((e) => setErrors([e instanceof Error ? e.message : String(e)]));
  }, [open, enrollmentId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!enrollmentId || !initial) return;
    const changed: { parentPhone?: string; parentEmail?: string; studentPhone?: string } = {};
    (Object.keys(f) as Array<keyof typeof f>).forEach((k) => { if (f[k].trim() !== initial[k]) changed[k] = f[k].trim(); });
    if (!Object.keys(changed).length) { setErrors(["Change at least one contact."]); return; }
    setBusy(true); setErrors([]);
    try {
      const r = await api.fixContact(enrollmentId, { ...changed, requestId });
      const what = r.resent === "onboarding_link" ? "form link re-sent" : r.resent === "apk_link" ? "app link re-sent" : "nothing to re-send at this stage";
      toast({ tone: "ok", text: r.queued === false ? "Contact already updated" : `Contact updated, ${what}`, detail: who ? `For ${who}. Quiet hours still apply.` : undefined });
      refreshAll();
      onClose();
    } catch (err) {
      const list = err instanceof ApiError && Array.isArray(err.errors) ? (err.errors as string[]) : [err instanceof Error ? err.message : String(err)];
      setErrors(list);
    } finally { setBusy(false); }
  }

  const field = (k: keyof typeof f, label: string, type: string) => {
    const bad = errors.find((x) => x.startsWith(k + ":"));
    return (
      <label className="block">
        <span className="label">{label}</span>
        <input className={`input w-full ${bad ? "border-signal" : ""}`} type={type} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} aria-invalid={!!bad} />
        {bad && <span className="mt-1 block text-[12.5px] font-medium text-signal">{bad.slice(k.length + 1).trim()}</span>}
      </label>
    );
  };
  const general = errors.filter((x) => !/^(parentPhone|parentEmail|studentPhone):/.test(x));

  return (
    <Modal open={open} onClose={onClose} title={`Fix contact details${who ? ` for ${who.split(" ")[0]}` : ""}`}>
      <p className="mb-4 text-[13px] text-ink-2">Correct the number or email. We'll re-send the link for the stage they're in.</p>
      {!initial && !errors.length ? <div className="h-40 animate-pulse rounded bg-paper-2" /> : (
        <form onSubmit={submit} className="space-y-3">
          {field("parentPhone", "Parent phone", "tel")}
          {field("parentEmail", "Parent email", "email")}
          {field("studentPhone", "Student phone (optional)", "tel")}
          {general.length > 0 && <div className="rounded border border-signal/30 bg-signal-wash px-3 py-2 text-[13px] text-signal" role="alert">{general.join(" ")}</div>}
          <div className="flex items-center justify-between gap-3 pt-2">
            <span className="hint">Request <code className="text-[11px]">{requestId.slice(0, 8)}</code></span>
            <button className="btn btn-primary" disabled={busy || !initial}>{busy ? "Saving…" : "Save and re-send"}</button>
          </div>
        </form>
      )}
    </Modal>
  );
}

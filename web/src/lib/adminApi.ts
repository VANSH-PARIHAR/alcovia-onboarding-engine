// Admin HTTP client. All times are UTC ISO strings.
import { useCallback, useEffect, useRef, useState } from "react";

export type Stage = "AWAITING_FORM" | "AWAITING_FIRST_LOGIN" | "IN_APP_ONBOARDING" | "ACTIVE";

export type ClockInfo = {
  now: string;
  offsetSeconds: number;
  istLabel: string;
  inQuietHours: boolean;
  nextWindowChange: string | null;
  nextScheduledAction: { at: string; label: string } | null;
};

export type Overview = {
  stageCounts: Record<Stage, number>;
  needsAttentionCount: number;
  paused: number;
  escalated: number;
  sentToday: number;
  failedToday: number;
  heldNow: number;
  worker: { lastTickAt: string | null; alive: boolean };
  clock: ClockInfo;
  funnel: Array<{ step: string; label: string; count: number }>;
  medianHoursToActive: number | null;
};

export type StudentRow = {
  enrollmentId: string;
  studentName: string;
  grade: number | null;
  parentName: string;
  parentPhone: string | null;
  parentEmail: string | null;
  croName: string | null;
  source: "payment" | "trial" | string;
  stage: Stage;
  stageEnteredAt: string;
  timeInStageSeconds: number;
  stuck: boolean;
  paused: boolean;
  escalationLevel: number;
  remindersSent: number;
  nextActionAt: string | null;
  lastDelivery: { channel: string; status: string; at: string } | null;
};

export type Delivery = {
  id: string;
  channel: string;
  toAddress: string;
  status: string;
  heldReason: string | null;
  sendAfter: string | null;
  attempts: number;
  lastError: string | null;
  errorClass: string | null;
  sentAt: string | null;
  deliveredAt: string | null;
  body: string | null;
};

export type Message = {
  id: string;
  templateKey: string;
  recipientType: "parent" | "student" | "cro" | string;
  routing: string;
  status: string;
  createdAt: string;
  deliveries: Delivery[];
};

export type EventRow = {
  id?: string;
  type?: string;
  kind?: string;
  fromStage?: string | null;
  toStage?: string | null;
  actor?: string;
  reason?: string | null;
  createdAt?: string;
  at?: string;
  [k: string]: unknown;
};

export type Person = { id?: string; name?: string; phone?: string | null; email?: string | null; [k: string]: unknown };

export type StudentDetail = {
  enrollment: {
    id: string;
    stage: Stage;
    paused: boolean;
    escalationLevel?: number;
    escalation_level?: number;
    source?: string;
    remindersSent?: number;
    stageEnteredAt?: string;
    createdAt?: string;
    [k: string]: unknown;
  };
  student: Person & { grade?: number | null };
  parent: Person;
  cro: Person | null;
  events: EventRow[];
  messages: Message[];
  answers: Array<{ questionId: string; prompt?: string; answer: unknown; answeredAt?: string }>;
};

export type OutboxRow = {
  id: string;
  channel: string;
  toAddress: string;
  body: string;
  acceptedAt: string;
  outcome: string;
  deliveryStatus: string;
  studentName: string | null;
  templateKey: string;
};

export type AttentionKind =
  | "failed_send" | "bounced_email" | "invalid_number" | "stuck" | "escalated" | "bad_webhook" | "worker_down" | "uncertain_send";
export type AttentionItem = {
  kind: AttentionKind;
  severity: "high" | "medium";
  enrollmentId?: string;
  studentName?: string;
  title: string;
  detail: string;
  at: string;
};

export type ChannelKey = "onboarding_link" | "form_reminder" | "apk_link" | "apk_reminder" | "cro" | "study_log_nudge";
export type Settings = {
  timezone: string;
  quietStart: string;
  quietEnd: string;
  reminderIntervalMinutes: number;
  maxReminders: number;
  escalation: { dailyParentNudges: number };
  linkExpiryDays: number;
  stuckAfterHours: number;
  channels: Record<ChannelKey, { routing: "all" | "single"; order: string[] }>;
  retry: { maxAttemptsPerChannel: number; baseSeconds: number; capSeconds: number };
  failureInjection: { whatsapp: number; sms: number; email: number };
  stage6: { enabled: boolean; studyLogDueBy: string; parentAfterMissedDays: number; croAfterMissedDays: number };
};

export type Template = { key: string; channel: string; body: string; [k: string]: unknown };

export type ShowIf = null | { q: string; op: "eq" | "neq" | "in" | "includes"; value: unknown } | { all: ShowIf[] } | { any: ShowIf[] };
export type Question = {
  id: string;
  prompt: string;
  help?: string;
  type: "single" | "multi" | "text" | "scale";
  options?: Array<{ value: string; label: string }>;
  showIf: ShowIf;
  sets?: Record<string, string>;
};
export type QuestionTree = { questions: Question[] };

export type Staff = { id: string; name: string; role?: string; [k: string]: unknown };
export type WebhookRow = { id?: string; eventId?: string; event_id?: string; signatureOk?: boolean; signature_ok?: boolean; duplicate?: boolean; receivedAt?: string; received_at?: string; [k: string]: unknown };

/* ------------------------------------------------------------------ */
/* transport                                                           */
/* ------------------------------------------------------------------ */

export class ApiError extends Error {
  status: number;
  errors: unknown;
  constructor(status: number, message: string, errors?: unknown) {
    super(message);
    this.status = status;
    this.errors = errors;
  }
}

const BASE = "/api/admin";

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method,
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "The server isn't answering. Is `bun run dev` running?");
  }
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* non-JSON body */ }
  if (!res.ok) {
    const d = data as { error?: string; message?: string; errors?: unknown } | null;
    const errs = Array.isArray(d?.errors) ? (d!.errors as unknown[]).map(String) : null;
    throw new ApiError(res.status, errs?.length ? errs.join(" ") : d?.error ?? d?.message ?? `Request failed (${res.status})`, errs ?? d?.errors);
  }
  return data as T;
}

/** Notifies every poller to refetch now (after an action). */
const listeners = new Set<() => void>();
export function refreshAll() { listeners.forEach((f) => f()); }

/* ------------------------------------------------------------------ */
/* endpoints                                                           */
/* ------------------------------------------------------------------ */

const enc = encodeURIComponent;

export const api = {
  overview: () => req<Overview>("GET", "/overview"),
  clock: () => req<ClockInfo>("GET", "/clock"),
  advance: (minutes: number) => req<ClockInfo>("POST", "/clock/advance", { minutes }),
  jumpNext: () => req<ClockInfo>("POST", "/clock/jump-next"),
  jumpIst: (time: string) => req<ClockInfo>("POST", "/clock/jump-ist", { time }),

  students: (p: { stage?: string; q?: string } = {}) => {
    const qs = new URLSearchParams();
    if (p.stage) qs.set("stage", p.stage);
    if (p.q) qs.set("q", p.q);
    const s = qs.toString();
    return req<StudentRow[]>("GET", "/students" + (s ? "?" + s : ""));
  },
  student: (id: string) => req<StudentDetail>("GET", `/students/${enc(id)}`),
  grantTrial: (b: { studentName: string; grade: number; parentName: string; parentPhone: string; parentEmail: string; studentPhone?: string; croId?: string; requestId: string }) =>
    req<{ enrollmentId: string; duplicate: boolean }>("POST", "/trials", b),
  pause: (id: string) => req<unknown>("POST", `/enrollments/${enc(id)}/pause`),
  resume: (id: string) => req<unknown>("POST", `/enrollments/${enc(id)}/resume`),
  resend: (id: string, step: "onboarding_link" | "apk_link" | "reminder", requestId: string) =>
    req<{ queued: boolean }>("POST", `/enrollments/${enc(id)}/resend`, { step, requestId }),

  fixContact: (id: string, b: { parentPhone?: string; parentEmail?: string; studentPhone?: string; requestId: string }) =>
    req<{ ok: boolean; resent: "onboarding_link" | "apk_link" | null; queued: boolean }>("PUT", `/enrollments/${enc(id)}/contact`, b),

  outbox: (channel?: string) => req<OutboxRow[]>("GET", `/outbox?limit=200${channel ? "&channel=" + enc(channel) : ""}`),
  needsAttention: () => req<AttentionItem[]>("GET", "/needs-attention"),

  settings: () => req<Settings>("GET", "/settings"),
  saveSettings: (s: Settings) => req<Settings>("PUT", "/settings", s),
  templates: () => req<Template[]>("GET", "/templates"),
  saveTemplate: (t: { key: string; channel: string; body: string }) => req<unknown>("PUT", "/templates", t),
  tree: () => req<{ version: number; tree: QuestionTree; explain?: string }>("GET", "/question-tree"),
  saveTree: (tree: QuestionTree) => req<{ version: number }>("PUT", "/question-tree", { tree }),
  staff: () => req<Staff[]>("GET", "/staff"),
  webhooks: () => req<WebhookRow[]>("GET", "/webhooks"),

  demoPayment: (b: { studentName: string; grade: number; parentName: string; parentPhone: string; parentEmail: string; studentPhone?: string; times?: 1 | 3; badSignature?: boolean }) =>
    req<{ results: Array<{ status?: number; duplicate: boolean }>; enrollmentId: string | null; paymentId?: string; eventId?: string }>("POST", "/demo/payment", b),
  demoReset: () => req<unknown>("POST", "/demo/reset"),
};

/* ------------------------------------------------------------------ */
/* polling hook                                                        */
/* ------------------------------------------------------------------ */

/** Live data: fetches now, every `ms`, and whenever refreshAll() is called. Keeps the last good data on error. */
export function usePoll<T>(fn: () => Promise<T>, deps: unknown[] = [], ms = 2000) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const alive = useRef(true);
  const inFlight = useRef(false);

  const load = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const d = await fnRef.current();
      if (alive.current) { setData(d); setError(null); }
    } catch (e) {
      if (alive.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      inFlight.current = false;
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    setData(null);
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, ms);
    listeners.add(load);
    return () => { alive.current = false; clearInterval(t); listeners.delete(load); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { data, error, loading: data === null && error === null, refresh: load };
}

export const newRequestId = () => crypto.randomUUID();

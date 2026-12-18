// Admin API (/api/admin/*). Auth is MOCKED for the take-home (README says so); a real build puts SSO in front.
// Reads are plain SQL over the source-of-truth tables; every WRITE goes through the engine
// (startEnrollment / pause / resume / manualResend / clock), so the admin can't bypass the rules.
import { Hono } from "hono";
import { z } from "zod";
import { DateTime } from "luxon";
import { createHmac, randomBytes } from "node:crypto";
import { sql } from "../db";
import {
  clock, getSettings, SettingsSchema, startEnrollment, pauseEnrollment, resumeEnrollment, manualResend, tick,
  inQuietHours, nextWindowChange, windowOf,
} from "../engine";
import { validateTree, TreeSchema, explain } from "../stage5/tree";

export const adminRoutes = new Hono().basePath("/api/admin");
const ZONE = "Asia/Kolkata";

// snake_case DB rows -> camelCase JSON, so SQL stays readable and the UI gets camelCase names.
const camelKey = (k: string) => k.replace(/_([a-z])/g, (_, ch: string) => ch.toUpperCase());
function camel<T = Record<string, unknown>>(row: Record<string, unknown> | undefined | null): T | null {
  if (!row) return null;
  return Object.fromEntries(Object.entries(row).map(([k, v]) => [camelKey(k), v])) as T;
}
const camelAll = (rows: readonly Record<string, unknown>[]) => rows.map((r) => camel(r));
const iso = (d: unknown) => (d == null ? null : new Date(d as string).toISOString()); // format only, not business time

// ---------- clock ----------
async function clockInfo() {
  const now = await clock.now();
  const settings = await getSettings();
  const [{ offset_seconds }] = (await sql`SELECT offset_seconds FROM app_clock WHERE id = 1`) as unknown as [{ offset_seconds: string }];
  // The next thing the engine will do on its own: a due delivery or a planned reminder/escalation.
  const [next] = await sql<{ at: Date; label: string }[]>`
    SELECT at, label FROM (
      SELECT d.send_after AS at,
             'Send ' || m.template_key || ' via ' || d.channel || CASE WHEN d.status = 'held' THEN ' (held: quiet hours)' ELSE '' END || ' · ' || st.name AS label
      FROM deliveries d JOIN messages m ON m.id = d.message_id JOIN enrollments e ON e.id = m.enrollment_id JOIN students st ON st.id = e.student_id
      WHERE d.status IN ('queued','held') AND NOT e.paused
      UNION ALL
      SELECT e.next_action_at, 'Plan next reminder/escalation · ' || st.name
      FROM enrollments e JOIN students st ON st.id = e.student_id
      WHERE e.next_action_at IS NOT NULL AND NOT e.paused AND e.closed_at IS NULL
    ) x ORDER BY at LIMIT 1`;
  return {
    now: now.toISOString(),
    offsetSeconds: Number(offset_seconds),
    istLabel: DateTime.fromJSDate(now).setZone(ZONE).toFormat("ccc d LLL, HH:mm"),
    inQuietHours: inQuietHours(now, settings),
    nextWindowChange: iso(nextWindowChange(now, windowOf(settings))),
    nextScheduledAction: next ? { at: iso(next.at), label: next.label } : null,
  };
}

adminRoutes.get("/clock", async (c) => c.json(await clockInfo()));
adminRoutes.post("/clock/advance", async (c) => {
  const { minutes } = z.object({ minutes: z.number().int().min(1).max(60 * 24 * 14) }).parse(await c.req.json());
  await clock.advance(minutes);
  await tick(); // advance() doesn't tick by itself; tick once so the UI shows the consequences straight away
  return c.json(await clockInfo());
});
adminRoutes.post("/clock/jump-next", async (c) => {
  await clock.jumpToNext(); // ticks by itself
  return c.json(await clockInfo());
});
adminRoutes.post("/clock/jump-ist", async (c) => {
  const { time } = z.object({ time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) }).parse(await c.req.json());
  await clock.jumpToIst(time);
  await tick();
  return c.json(await clockInfo());
});

// ---------- overview ----------
adminRoutes.get("/overview", async (c) => {
  const [counts] = await sql`
    SELECT count(*) FILTER (WHERE stage = 'AWAITING_FORM')::int AS "AWAITING_FORM",
           count(*) FILTER (WHERE stage = 'AWAITING_FIRST_LOGIN')::int AS "AWAITING_FIRST_LOGIN",
           count(*) FILTER (WHERE stage = 'IN_APP_ONBOARDING')::int AS "IN_APP_ONBOARDING",
           count(*) FILTER (WHERE stage = 'ACTIVE')::int AS "ACTIVE",
           count(*) FILTER (WHERE paused)::int AS paused,
           count(*) FILTER (WHERE escalation_level >= 1 AND stage <> 'ACTIVE')::int AS escalated,
           count(*)::int AS total,
           count(form_submitted_at)::int AS form_done, count(first_login_at)::int AS login_done, count(onboarded_at)::int AS onboarded,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM onboarded_at - created_at) / 3600) AS median_hours
    FROM enrollments WHERE closed_at IS NULL`;
  // "today" = the IST calendar day of the BUSINESS clock
  const [d] = await sql`
    WITH day AS (SELECT (date_trunc('day', app_now() AT TIME ZONE ${ZONE}) AT TIME ZONE ${ZONE}) AS start)
    SELECT count(*) FILTER (WHERE sent_at >= day.start)::int AS sent_today,
           count(*) FILTER (WHERE status IN ('failed','dead','bounced') AND updated_at >= day.start)::int AS failed_today,
           count(*) FILTER (WHERE status = 'held')::int AS held_now
    FROM deliveries, day`;
  const [na] = await sql`SELECT count(*)::int AS n FROM needs_attention`;
  const [hb] = await sql`SELECT last_tick_at, (last_tick_at > now() - interval '30 seconds') AS alive FROM worker_heartbeat WHERE id = 1`;
  const c0 = counts!;
  return c.json({
    stageCounts: { AWAITING_FORM: c0.AWAITING_FORM, AWAITING_FIRST_LOGIN: c0.AWAITING_FIRST_LOGIN, IN_APP_ONBOARDING: c0.IN_APP_ONBOARDING, ACTIVE: c0.ACTIVE },
    needsAttentionCount: na!.n,
    paused: c0.paused, escalated: c0.escalated,
    sentToday: d!.sent_today, failedToday: d!.failed_today, heldNow: d!.held_now,
    worker: { lastTickAt: iso(hb?.last_tick_at), alive: Boolean(hb?.alive) },
    clock: await clockInfo(),
    // how many enrollments ever REACHED each step (not where they are now): the zero-touch funnel
    funnel: [
      { step: "enrolled", label: "Enrolled", count: c0.total },
      { step: "form_submitted", label: "Form submitted", count: c0.form_done },
      { step: "first_login", label: "Logged into app", count: c0.login_done },
      { step: "active", label: "Onboarded (Active)", count: c0.onboarded },
    ],
    medianHoursToActive: c0.median_hours == null ? null : Math.round(Number(c0.median_hours) * 10) / 10,
  });
});

// ---------- students ----------
const STAGES = ["AWAITING_FORM", "AWAITING_FIRST_LOGIN", "IN_APP_ONBOARDING", "ACTIVE"] as const;

adminRoutes.get("/students", async (c) => {
  const stage = c.req.query("stage");
  const q = c.req.query("q")?.trim();
  const stageOk = stage && (STAGES as readonly string[]).includes(stage) ? stage : null;
  const like = q ? `%${q}%` : null;
  const rows = await sql`
    SELECT e.id AS enrollment_id, st.name AS student_name, st.grade, p.name AS parent_name, p.phone AS parent_phone,
           p.email AS parent_email, cro.name AS cro_name, e.source, e.stage, e.stage_entered_at,
           extract(epoch FROM app_now() - e.stage_entered_at)::int AS time_in_stage_seconds,
           (e.stage <> 'ACTIVE' AND NOT e.paused AND app_now() - e.stage_entered_at >
              make_interval(hours => coalesce((SELECT (data->>'stuckAfterHours')::int FROM settings WHERE id = 1), 24))) AS stuck,
           e.paused, e.escalation_level, e.reminders_sent, e.next_action_at,
           (SELECT json_build_object('channel', d.channel, 'status', d.status, 'at', d.updated_at)
              FROM deliveries d JOIN messages m ON m.id = d.message_id
              WHERE m.enrollment_id = e.id ORDER BY d.updated_at DESC LIMIT 1) AS last_delivery
    FROM enrollments e JOIN students st ON st.id = e.student_id
    LEFT JOIN LATERAL (SELECT * FROM parents WHERE student_id = st.id LIMIT 1) p ON true
    LEFT JOIN staff cro ON cro.id = st.cro_id
    WHERE e.closed_at IS NULL
      AND (${stageOk}::text IS NULL OR e.stage = ${stageOk})
      AND (${like}::text IS NULL OR st.name ILIKE ${like} OR p.name ILIKE ${like} OR p.phone ILIKE ${like} OR p.email ILIKE ${like})
    ORDER BY e.stage_entered_at DESC`;
  return c.json(camelAll(rows));
});

adminRoutes.get("/students/:id", async (c) => {
  const id = c.req.param("id");
  if (!z.uuid().safeParse(id).success) return c.json({ error: "Not found" }, 404);
  const [enr] = await sql`SELECT * FROM enrollments WHERE id = ${id}`;
  if (!enr) return c.json({ error: "Not found" }, 404);
  const [student] = await sql`SELECT * FROM students WHERE id = ${enr.student_id}`;
  const [parent] = await sql`SELECT * FROM parents WHERE student_id = ${enr.student_id} LIMIT 1`;
  const [cro] = student?.cro_id ? await sql`SELECT id, name, email, phone FROM staff WHERE id = ${student.cro_id}` : [];
  const events = await sql`SELECT * FROM enrollment_events WHERE enrollment_id = ${id} ORDER BY at, id`;
  const msgs = await sql`
    SELECT m.id, m.template_key, m.recipient_type, m.routing, m.status, m.created_at,
           coalesce((SELECT json_agg(json_build_object(
              'id', d.id, 'channel', d.channel, 'toAddress', d.to_address, 'status', d.status, 'heldReason', d.held_reason,
              'sendAfter', d.send_after, 'attempts', d.attempts, 'lastError', d.last_error, 'errorClass', d.error_class,
              'sentAt', d.sent_at, 'deliveredAt', d.delivered_at, 'body', d.body) ORDER BY d.created_at)
             FROM deliveries d WHERE d.message_id = m.id), '[]') AS deliveries
    FROM messages m WHERE m.enrollment_id = ${id} ORDER BY m.created_at, m.id`;
  // answers with their prompts, from the tree version this student is pinned to
  const answers = await sql`
    SELECT a.question_id, a.answer, a.answered_at, q->>'prompt' AS prompt
    FROM onboarding_answers a
    LEFT JOIN question_trees t ON t.version = a.tree_version
    LEFT JOIN LATERAL jsonb_array_elements(t.tree->'questions') q ON q->>'id' = a.question_id
    WHERE a.enrollment_id = ${id} ORDER BY a.answered_at`;
  return c.json({
    enrollment: camel(enr), student: camel(student), parent: camel(parent), cro: camel(cro),
    events: camelAll(events), messages: camelAll(msgs), answers: camelAll(answers),
  });
});

// ---------- actions (all through the engine) ----------
const TrialBody = z.object({
  studentName: z.string().trim().min(2), grade: z.coerce.number().int().min(1).max(12),
  parentName: z.string().trim().min(2), parentPhone: z.string().trim().regex(/^\+?\d{10,13}$/, "Enter a 10-digit phone number"),
  parentEmail: z.email(), studentPhone: z.string().trim().regex(/^\+?\d{10,13}$/).optional().or(z.literal("").transform(() => undefined)),
  croId: z.uuid().optional(), requestId: z.string().min(8),
});
adminRoutes.post("/trials", async (c) => {
  const p = TrialBody.safeParse(await c.req.json().catch(() => null));
  if (!p.success) return c.json({ errors: p.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }, 400);
  const b = p.data;
  // requestId (made once when the form opens) is the source_ref, so a double-click can't enroll twice.
  const r = await startEnrollment({
    source: "trial", sourceRef: b.requestId,
    student: { name: b.studentName, grade: b.grade, phone: b.studentPhone },
    parent: { name: b.parentName, phone: b.parentPhone, email: b.parentEmail },
    croId: b.croId, actor: "admin",
  });
  return c.json(r);
});

adminRoutes.post("/enrollments/:id/pause", async (c) => { await pauseEnrollment(c.req.param("id"), "admin"); return c.json({ ok: true }); });
adminRoutes.post("/enrollments/:id/resume", async (c) => { await resumeEnrollment(c.req.param("id"), "admin"); return c.json({ ok: true }); });
adminRoutes.post("/enrollments/:id/resend", async (c) => {
  const p = z.object({ step: z.enum(["onboarding_link", "apk_link", "reminder"]), requestId: z.string().min(8) })
    .safeParse(await c.req.json().catch(() => null));
  if (!p.success) return c.json({ errors: p.error.issues.map((i) => i.message) }, 400);
  return c.json(await manualResend(c.req.param("id"), p.data.step, p.data.requestId, "admin"));
});

// Fix a contact (the "Fix contact" button on Needs attention / student page), then resend the current step.
// Two transactions on purpose: the contact fix must stick even if the resend is refused (e.g. stage is ACTIVE).
const Phone = z.string().trim().regex(/^\+?\d{10,13}$/, "Enter a 10-digit phone number");
adminRoutes.put("/enrollments/:id/contact", async (c) => {
  const id = c.req.param("id");
  const p = z.object({ parentPhone: Phone.optional(), parentEmail: z.email().optional(), studentPhone: Phone.optional(), requestId: z.string().min(8) })
    .refine((b) => b.parentPhone || b.parentEmail || b.studentPhone, "Change at least one contact")
    .safeParse(await c.req.json().catch(() => null));
  if (!p.success) return c.json({ errors: p.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`) }, 400);
  const b = p.data;
  const stage = await sql.begin(async (tx) => {
    const [e] = await tx`
      SELECT e.stage, e.student_id, p.phone AS parent_phone, p.email AS parent_email, s.phone AS student_phone
      FROM enrollments e JOIN students s ON s.id = e.student_id LEFT JOIN parents p ON p.student_id = s.id
      WHERE e.id = ${id} FOR UPDATE OF e`;
    if (!e) return null;
    // Only what actually differs (so a double-click doesn't log the same change twice).
    const changed: Record<string, string> = {};
    if (b.parentPhone && b.parentPhone !== e.parent_phone) changed.parentPhone = b.parentPhone;
    if (b.parentEmail && b.parentEmail !== e.parent_email) changed.parentEmail = b.parentEmail;
    if (b.studentPhone && b.studentPhone !== e.student_phone) changed.studentPhone = b.studentPhone;
    // A new number/email gets a clean slate: 'invalid'/'bounced' described the OLD address.
    if (changed.parentPhone) await tx`UPDATE parents SET phone = ${changed.parentPhone}, phone_status = 'ok' WHERE student_id = ${e.student_id}`;
    if (changed.parentEmail) await tx`UPDATE parents SET email = ${changed.parentEmail}, email_status = 'ok' WHERE student_id = ${e.student_id}`;
    if (changed.studentPhone) await tx`UPDATE students SET phone = ${changed.studentPhone} WHERE id = ${e.student_id}`;
    if (Object.keys(changed).length) {
      await tx`INSERT INTO enrollment_events (enrollment_id, type, actor, reason, payload)
               VALUES (${id}, 'contact_updated', 'admin', ${"Updated " + Object.keys(changed).join(", ")}, ${tx.json(changed)})`;
    }
    return e.stage as string;
  });
  if (!stage) return c.json({ error: "Not found" }, 404);
  // Resend the link for the step they're stuck on, keyed by requestId (a double-click won't send twice).
  const step = stage === "AWAITING_FORM" ? "onboarding_link" : stage === "AWAITING_FIRST_LOGIN" ? "apk_link" : null;
  const resend = step ? await manualResend(id, step, b.requestId, "admin") : { queued: false };
  return c.json({ ok: true, resent: step, queued: resend.queued });
});

// ---------- outbox + needs attention + webhooks ----------
adminRoutes.get("/outbox", async (c) => {
  const channel = c.req.query("channel") || null;
  const limit = Math.min(Math.max(Number(c.req.query("limit") ?? 200) || 200, 1), 1000);
  const rows = await sql`
    SELECT o.id, o.channel, o.to_address, o.body, o.accepted_at, o.outcome, d.status AS delivery_status,
           st.name AS student_name, m.template_key
    FROM provider_outbox o
    LEFT JOIN deliveries d ON d.id = o.idempotency_key
    LEFT JOIN messages m ON m.id = d.message_id
    LEFT JOIN enrollments e ON e.id = m.enrollment_id
    LEFT JOIN students st ON st.id = e.student_id
    WHERE (${channel}::text IS NULL OR o.channel = ${channel})
    ORDER BY o.accepted_at DESC, o.id DESC LIMIT ${limit}`;
  return c.json(camelAll(rows));
});

adminRoutes.get("/needs-attention", async (c) => {
  const rows = await sql`SELECT * FROM needs_attention ORDER BY (severity = 'high') DESC, at DESC`;
  return c.json(camelAll(rows));
});

adminRoutes.get("/webhooks", async (c) => {
  const rows = await sql`
    SELECT provider, event_id, signature_ok, received_at, processed_at, error, duplicate_count, left(raw_body, 400) AS raw_body
    FROM webhook_inbox ORDER BY received_at DESC LIMIT 50`;
  return c.json(camelAll(rows));
});

// ---------- settings / templates / tree / staff ----------
adminRoutes.get("/settings", async (c) => c.json(await getSettings()));
adminRoutes.put("/settings", async (c) => {
  const p = SettingsSchema.safeParse(await c.req.json().catch(() => null));
  if (!p.success) return c.json({ errors: p.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }, 400);
  await sql`UPDATE settings SET data = ${sql.json(p.data as never)}, updated_at = now(), updated_by = 'admin' WHERE id = 1`;
  return c.json(p.data);
});

adminRoutes.get("/templates", async (c) => {
  const rows = await sql`SELECT key, channel, body, updated_at FROM templates ORDER BY key, channel`;
  return c.json(camelAll(rows));
});
adminRoutes.put("/templates", async (c) => {
  const p = z.object({ key: z.string().min(1), channel: z.enum(["whatsapp", "sms", "email"]), body: z.string().trim().min(1).max(2000) })
    .safeParse(await c.req.json().catch(() => null));
  if (!p.success) return c.json({ errors: p.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }, 400);
  const { key, channel, body } = p.data;
  const [row] = await sql`
    INSERT INTO templates (key, channel, body) VALUES (${key}, ${channel}, ${body})
    ON CONFLICT (key, channel) DO UPDATE SET body = EXCLUDED.body, updated_at = now()
    RETURNING key, channel, body, updated_at`;
  return c.json(camel(row));
});

adminRoutes.get("/question-tree", async (c) => {
  const [row] = await sql`SELECT version, tree FROM question_trees WHERE status = 'published' ORDER BY version DESC LIMIT 1`;
  return c.json({ version: row?.version ?? null, tree: row?.tree ?? null, explain });
});
adminRoutes.put("/question-tree", async (c) => {
  const body = (await c.req.json().catch(() => null)) as { tree?: unknown } | null;
  const errors = validateTree(body?.tree);
  if (errors.length) return c.json({ errors }, 400);
  // Publishing = a NEW version. Students already onboarding stay pinned to the version they started on.
  const [row] = await sql`INSERT INTO question_trees (tree, created_by) VALUES (${sql.json(TreeSchema.parse(body!.tree) as never)}, 'admin') RETURNING version`;
  return c.json({ version: row!.version });
});

adminRoutes.get("/staff", async (c) => c.json(camelAll(await sql`SELECT id, name, role, email, phone FROM staff ORDER BY role, name`)));

// ---------- demo helpers ----------
const WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET ?? "dev_webhook_secret";

// Builds a real Razorpay-shaped payment.captured body, signs it exactly like Razorpay does
// (hex HMAC-SHA256 of the raw body), and POSTs it to OUR OWN webhook, optionally 3× to show idempotency.
adminRoutes.post("/demo/payment", async (c) => {
  const p = z.object({
    studentName: z.string().min(2), grade: z.coerce.number().int(), parentName: z.string().min(2),
    parentPhone: z.string().min(10), parentEmail: z.email(), studentPhone: z.string().optional(),
    times: z.union([z.literal(1), z.literal(3)]).optional(), badSignature: z.boolean().optional(),
  }).safeParse(await c.req.json().catch(() => null));
  if (!p.success) return c.json({ errors: p.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }, 400);
  const b = p.data;
  const out = await sendDemoWebhook(b, b.times ?? 1, b.badSignature ?? false);
  return c.json(out);
});

export async function sendDemoWebhook(
  b: { studentName: string; grade: number; parentName: string; parentPhone: string; parentEmail: string; studentPhone?: string },
  times = 1, badSignature = false,
) {
  const paymentId = "pay_" + randomBytes(7).toString("hex");
  const raw = JSON.stringify({
    entity: "event", event: "payment.captured", account_id: "acc_demo",
    payload: { payment: { entity: {
      id: paymentId, entity: "payment", amount: 4999900, currency: "INR", status: "captured", method: "upi",
      email: b.parentEmail, contact: b.parentPhone,
      notes: { student_name: b.studentName, grade: String(b.grade), parent_name: b.parentName,
               parent_phone: b.parentPhone, parent_email: b.parentEmail, student_phone: b.studentPhone ?? "" },
    } } },
    created_at: Math.floor(Date.now() / 1000),
  });
  const signature = createHmac("sha256", badSignature ? "wrong_secret" : WEBHOOK_SECRET).update(raw).digest("hex");
  const eventId = "evt_" + randomBytes(7).toString("hex"); // same id on every retry, like a real provider retry
  const { app } = await import("../app"); // lazy: app.ts imports this file
  const results: { status: number; duplicate: boolean }[] = [];
  for (let i = 0; i < times; i++) {
    const res = await app.request("/api/webhooks/razorpay", {
      method: "POST", body: raw,
      headers: { "Content-Type": "application/json", "X-Razorpay-Signature": signature, "X-Razorpay-Event-Id": eventId },
    });
    const j = (await res.json().catch(() => ({}))) as { duplicate?: boolean };
    results.push({ status: res.status, duplicate: Boolean(j.duplicate) });
  }
  const [e] = await sql`SELECT id FROM enrollments WHERE source = 'payment' AND source_ref = ${paymentId}`;
  return { results, enrollmentId: (e?.id as string) ?? null, paymentId, eventId };
}

adminRoutes.post("/demo/reset", async (c) => {
  const { resetAndSeed } = await import("../seed");
  const summary = await resetAndSeed();
  return c.json({ ok: true, ...summary, clock: await clockInfo() });
});


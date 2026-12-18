// Public routes (no admin auth): the payment webhook, the parent form, the APK link, the student
// app's first login, and the manual tick.
import { Hono } from "hono";
import { createHmac, timingSafeEqual, randomUUID } from "node:crypto";
import { z } from "zod";
import { sql } from "../db";
import {
  startEnrollment, transition, enqueueMessage, getSettings, tick,
  hashToken, mintToken, findToken, formLink, apkLink,
} from "../engine";

export const publicRoutes = new Hono();

const WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET ?? "dev_webhook_secret";

// ---------- Stage 1: Razorpay payment.captured webhook ----------
function signatureOk(rawBody: string, signature: string | undefined): boolean {
  if (!signature) return false;
  const expected = createHmac("sha256", WEBHOOK_SECRET).update(rawBody).digest("hex");
  const a = Buffer.from(expected), b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b); // constant time: no timing leaks
}

const Notes = z.object({
  student_name: z.string().min(1), parent_name: z.string().min(1),
  grade: z.coerce.number().int().optional(),
  parent_phone: z.string().optional(), parent_email: z.string().optional(), student_phone: z.string().optional(),
});

publicRoutes.post("/api/webhooks/razorpay", async (c) => {
  // Verify the signature on the RAW body (re-serialized JSON would not match byte for byte).
  const raw = await c.req.text();
  const sigOk = signatureOk(raw, c.req.header("x-razorpay-signature"));
  let body: any = null;
  try { body = JSON.parse(raw); } catch { /* stored as-is below */ }
  const paymentId: string | undefined = body?.payload?.payment?.entity?.id;
  const eventId = c.req.header("x-razorpay-event-id") ?? paymentId ?? `unknown:${randomUUID()}`;

  if (!sigOk) {
    // Stored (so it shows in needs-attention) under its own key, so a forged copy can never
    // mark the REAL event as a duplicate.
    await sql`INSERT INTO webhook_inbox (provider, event_id, raw_body, signature_ok, error)
              VALUES ('razorpay', ${`unverified:${eventId}:${randomUUID()}`}, ${raw}, false, 'bad signature')`;
    return c.json({ ok: false, error: "bad signature" }, 401);
  }

  // Layer 1 of idempotency: the inbox primary key. A retry bumps duplicate_count instead of inserting.
  const [inbox] = await sql`
    INSERT INTO webhook_inbox (provider, event_id, raw_body, signature_ok) VALUES ('razorpay', ${eventId}, ${raw}, true)
    ON CONFLICT (provider, event_id) DO UPDATE SET duplicate_count = webhook_inbox.duplicate_count + 1
    RETURNING processed_at, (xmax = 0) AS inserted`;
  if (!inbox!.inserted && inbox!.processed_at) return c.json({ ok: true, duplicate: true });

  if (body?.event !== "payment.captured" || !paymentId) {
    await sql`UPDATE webhook_inbox SET processed_at = app_now(), error = NULL WHERE provider = 'razorpay' AND event_id = ${eventId}`;
    return c.json({ ok: true, duplicate: false, ignored: true });
  }
  // Razorpay notes are free-form strings: treat null / "" as "not given" instead of rejecting the payment.
  const rawNotes = Object.fromEntries(
    Object.entries(body.payload.payment.entity.notes ?? {}).filter(([, v]) => v !== null && v !== ""),
  );
  const notes = Notes.safeParse(rawNotes);
  if (!notes.success) {
    const error = notes.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    await sql`UPDATE webhook_inbox SET error = ${error} WHERE provider = 'razorpay' AND event_id = ${eventId}`;
    return c.json({ ok: false, error }, 400);
  }
  try {
    const n = notes.data;
    // Layer 2 of idempotency: UNIQUE(source, source_ref) inside startEnrollment.
    const r = await startEnrollment({
      source: "payment", sourceRef: paymentId, actor: "razorpay",
      student: { name: n.student_name, grade: n.grade, phone: n.student_phone },
      parent: { name: n.parent_name, phone: n.parent_phone, email: n.parent_email },
    });
    await sql`UPDATE webhook_inbox SET processed_at = app_now(), error = NULL WHERE provider = 'razorpay' AND event_id = ${eventId}`;
    return c.json({ ok: true, duplicate: r.duplicate || !inbox!.inserted, enrollmentId: r.enrollmentId });
  } catch (e: any) {
    // Not processed: a 500 makes Razorpay retry, and the error shows in needs-attention meanwhile.
    await sql`UPDATE webhook_inbox SET error = ${String(e?.message ?? e)} WHERE provider = 'razorpay' AND event_id = ${eventId}`;
    return c.json({ ok: false, error: "processing failed" }, 500);
  }
});

// ---------- Stage 2: the parent form ----------
type FormState = "valid" | "expired" | "used" | "invalid";

async function formTokenState(tx: any, token: string, lock = false) {
  const t = await findToken(tx, token, "form");
  if (!t || t.revoked_at) return { state: "invalid" as FormState, t: null, e: null };
  const [e] = lock
    ? await tx`SELECT e.*, s.name AS student_name, p.name AS parent_name, p.id AS parent_id, s.id AS sid
                 FROM enrollments e JOIN students s ON s.id = e.student_id LEFT JOIN parents p ON p.student_id = s.id
                WHERE e.id = ${t.enrollment_id} FOR UPDATE OF e`
    : await tx`SELECT e.*, s.name AS student_name, p.name AS parent_name, p.id AS parent_id, s.id AS sid
                 FROM enrollments e JOIN students s ON s.id = e.student_id LEFT JOIN parents p ON p.student_id = s.id
                WHERE e.id = ${t.enrollment_id}`;
  // "used" = this family already submitted (from ANY of their links), so an old reminder link can't resubmit.
  const state: FormState = t.used_at || e?.form_submitted_at ? "used" : t.expired ? "expired" : "valid";
  return { state, t, e };
}

publicRoutes.get("/api/form/:token", async (c) => {
  const { state, t, e } = await formTokenState(sql, c.req.param("token"));
  if (state !== "valid") return c.json({ status: state });
  // Only what the form needs to greet the parent: no phone, no email, no ids.
  return c.json({
    status: state, studentFirstName: String(e.student_name).split(" ")[0], parentName: e.parent_name,
    expiresAt: new Date(t.expires_at).toISOString(),
  });
});

const FormBody = z.object({
  studentPhone: z.string().regex(/^\+?[0-9 ]{8,15}$/, "enter a valid phone number").optional().or(z.literal("")),
  studentEmail: z.email().optional().or(z.literal("")),
  school: z.string().min(1, "school is required"),
  city: z.string().min(1, "city is required"),
  examPrep: z.boolean(),
  interests: z.array(z.string()).default([]),
  consent: z.literal(true, { message: "consent is required" }),
});

publicRoutes.post("/api/form/:token", async (c) => {
  const parsed = FormBody.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) {
    return c.json({ errors: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) }, 400);
  }
  const f = parsed.data;
  const token = c.req.param("token");
  const result = await sql.begin(async (tx: any) => {
    const { state, t, e } = await formTokenState(tx, token, true); // row lock: two submits can't both win
    if (state !== "valid") return state;
    const s = await getSettings(tx);
    if (f.studentPhone || f.studentEmail) {
      await tx`UPDATE students SET phone = coalesce(${f.studentPhone || null}, phone), email = coalesce(${f.studentEmail || null}, email)
               WHERE id = ${e.sid}`;
    }
    await tx`UPDATE enrollments SET form_data = ${tx.json({ school: f.school, city: f.city, examPrep: f.examPrep, interests: f.interests, consent: true })}
             WHERE id = ${e.id}`;
    await tx`UPDATE link_tokens SET used_at = app_now() WHERE token_hash = ${t.token_hash}`;
    // Stage change + cancelling pending form reminders + the APK messages: one transaction.
    const moved = await transition(tx, e.id, "AWAITING_FORM", "AWAITING_FIRST_LOGIN", "parent", "form submitted");
    if (!moved) return "used";
    const link = apkLink(await mintToken(tx, e.id, "apk", s.linkExpiryDays));
    if (e.parent_id) {
      await enqueueMessage(tx, {
        enrollmentId: e.id, recipientType: "parent", recipientId: e.parent_id, templateKey: "apk_link",
        channelKey: "apk_link", dedupeKey: `${e.id}:apk_link:parent`, vars: { link },
      });
    }
    if (f.studentPhone) {
      await enqueueMessage(tx, {
        enrollmentId: e.id, recipientType: "student", recipientId: e.sid, templateKey: "apk_link",
        channelKey: "apk_link", dedupeKey: `${e.id}:apk_link:student`, vars: { link },
      });
    }
    return "ok";
  });
  if (result === "ok") return c.json({ ok: true });
  const code = result === "invalid" ? 404 : result === "expired" ? 410 : 409;
  return c.json({ ok: false, status: result }, code);
});

// An expired link: send a NEW link, only to the contact already on file (never to an address typed here).
publicRoutes.post("/api/form/:token/resend", async (c) => {
  const token = c.req.param("token");
  await sql.begin(async (tx: any) => {
    const { t, e } = await formTokenState(tx, token, true);
    if (!t || !e || e.stage !== "AWAITING_FORM" || !e.parent_id) return;
    const s = await getSettings(tx);
    const link = formLink(await mintToken(tx, e.id, "form", s.linkExpiryDays));
    // One resend per old link (dedupe on its hash): mashing the button doesn't spam the parent.
    const { messageId } = await enqueueMessage(tx, {
      enrollmentId: e.id, recipientType: "parent", recipientId: e.parent_id, templateKey: "onboarding_link",
      channelKey: "onboarding_link", dedupeKey: `${e.id}:link_resend:${t.token_hash}`, vars: { link },
    });
    if (messageId) {
      await tx`INSERT INTO enrollment_events (enrollment_id, type, actor, reason) VALUES (${e.id}, 'link_resent', 'parent', 'parent asked for a new link')`;
    }
  });
  return c.json({ ok: true }); // same answer either way: doesn't reveal whether the token exists
});

// ---------- Stage 3/4: APK link and the app's first login ----------
publicRoutes.get("/api/apk/:token", async (c) => {
  const token = c.req.param("token");
  const t = await findToken(sql, token, "apk");
  if (!t || t.revoked_at || t.expired) return c.json({ ok: false, status: t ? "expired" : "invalid" }, t ? 410 : 404);
  return c.json({ ok: true, downloadUrl: `/student?t=${token}` });
});

publicRoutes.post("/api/student/login", async (c) => {
  const { apkToken } = (await c.req.json().catch(() => ({}))) as { apkToken?: string };
  if (!apkToken) return c.json({ error: "apkToken required" }, 400);
  const out = await sql.begin(async (tx: any) => {
    const t = await findToken(tx, apkToken, "apk");
    if (!t || t.revoked_at || t.expired) return null;
    const [e] = await tx`
      SELECT e.id, e.stage, s.name FROM enrollments e JOIN students s ON s.id = e.student_id
       WHERE e.id = ${t.enrollment_id} FOR UPDATE OF e`;
    if (!e) return null;
    // The app's FIRST authenticated call = "installed and logged in". Later logins change nothing.
    if (e.stage === "AWAITING_FIRST_LOGIN") {
      await transition(tx, e.id, "AWAITING_FIRST_LOGIN", "IN_APP_ONBOARDING", "student", "first app login");
      // Pin the question tree version now, so editing the tree never changes a half-done session.
      await tx`UPDATE enrollments SET tree_version = (SELECT max(version) FROM question_trees WHERE status = 'published')
               WHERE id = ${e.id} AND tree_version IS NULL`;
    }
    const sessionToken = await mintToken(tx, e.id, "student_session", 30);
    return { sessionToken, student: { firstName: String(e.name).split(" ")[0] } };
  });
  if (!out) return c.json({ error: "invalid or expired link" }, 401);
  return c.json(out);
});

// ---------- One engine tick on demand (tests, demos) ----------
publicRoutes.post("/api/internal/tick", async (c) => c.json(await tick()));

// Exported for tests: sign a body the way Razorpay does.
export const signWebhook = (raw: string) => createHmac("sha256", WEBHOOK_SECRET).update(raw).digest("hex");

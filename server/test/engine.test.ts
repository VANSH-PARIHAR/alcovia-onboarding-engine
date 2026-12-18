// Engine integration tests against a real Postgres (alcovia_test).
// Setup once: DATABASE_URL=postgres://localhost:5432/alcovia_test bun src/db/migrate.ts --reset
// Run:        bun run test   (sets DATABASE_URL to alcovia_test)
import { test, expect, beforeEach, afterAll } from "bun:test";
import { Hono } from "hono";
import { DateTime } from "luxon";
import { sql, DATABASE_URL } from "../src/db";
import { publicRoutes, signWebhook } from "../src/routes/public";
import { tick, clock, startEnrollment } from "../src/engine";
import { claimDue, processDelivery } from "../src/engine/sender";
import { providerSend } from "../src/engine/mockProvider";

if (!DATABASE_URL.includes("alcovia_test")) throw new Error("engine tests must run against alcovia_test");

const app = new Hono().route("/", publicRoutes);

/** Tests may set business time anywhere (even backwards): we write the offset directly. */
async function setIst(iso: string) {
  const target = DateTime.fromISO(iso, { zone: "Asia/Kolkata" }).toJSDate();
  await sql`UPDATE app_clock SET offset_seconds = ceil(extract(epoch FROM (${target.toISOString()}::timestamptz - now())))::bigint WHERE id = 1`;
}

beforeEach(async () => {
  await sql`TRUNCATE enrollments, students, parents, staff, messages, deliveries, provider_outbox, link_tokens,
            webhook_inbox, enrollment_events, settings, templates CASCADE`;
  await sql`INSERT INTO staff (name, role, email) VALUES ('Riya CRO', 'cro', 'riya@alcovia.test')`;
  await setIst("2026-12-18T10:00");
});
afterAll(() => sql.end());

function paymentBody(payId: string, notes: Record<string, string> = {}) {
  return JSON.stringify({
    event: "payment.captured",
    payload: { payment: { entity: { id: payId, amount: 4999900, notes: {
      student_name: "Aarav Sharma", grade: "8", parent_name: "Neha Sharma",
      parent_phone: "+919876543210", parent_email: "neha@example.com", ...notes,
    } } } },
  });
}
const postWebhook = (raw: string, sig = signWebhook(raw)) =>
  app.request("/api/webhooks/razorpay", { method: "POST", body: raw, headers: { "x-razorpay-signature": sig, "content-type": "application/json" } });

async function enroll(notes: Record<string, string> = {}) {
  return startEnrollment({
    source: "payment", sourceRef: `pay_${crypto.randomUUID()}`, actor: "test",
    student: { name: "Aarav Sharma", grade: 8 },
    parent: { name: "Neha Sharma", phone: notes.phone ?? "+919876543210", email: notes.email ?? "neha@example.com" },
  });
}

test("duplicate webhook x3 -> 1 enrollment, 1 onboarding message; bad signature -> 401", async () => {
  const raw = paymentBody("pay_dup1");
  const results = [];
  for (let i = 0; i < 3; i++) results.push(await (await postWebhook(raw)).json());
  expect(results.map((r: any) => r.duplicate)).toEqual([false, true, true]);
  expect((await sql`SELECT count(*)::int AS n FROM enrollments`)[0]!.n).toBe(1);
  expect((await sql`SELECT count(*)::int AS n FROM messages WHERE template_key = 'onboarding_link'`)[0]!.n).toBe(1);
  expect((await sql`SELECT duplicate_count FROM webhook_inbox WHERE event_id = 'pay_dup1'`)[0]!.duplicate_count).toBe(2);
  const bad = await postWebhook(raw, "deadbeef");
  expect(bad.status).toBe(401);
  expect((await sql`SELECT count(*)::int AS n FROM webhook_inbox WHERE signature_ok = false`)[0]!.n).toBe(1);
});

test("end to end: webhook -> tick -> provider_outbox (parent WhatsApp + email, CRO email) -> delivered callback", async () => {
  await postWebhook(paymentBody("pay_e2e"));
  await tick();
  const out = await sql`SELECT channel, to_address FROM provider_outbox ORDER BY channel, to_address`;
  expect(out.map((r) => `${r.channel}:${r.to_address}`)).toEqual([
    "email:neha@example.com", "email:riya@alcovia.test", "whatsapp:+919876543210",
  ]);
  await clock.advance(2); // the mock provider calls back ~1 business minute later
  await tick();
  const [m] = await sql`SELECT status FROM messages WHERE template_key = 'onboarding_link'`;
  expect(m!.status).toBe("delivered");
});

test("crash after the provider accepted (lease expires) -> re-send -> exactly ONE provider_outbox row", async () => {
  await enroll();
  const claimed = await claimDue();
  const d = claimed.find((x) => x.channel === "whatsapp")!;
  // The worker sends... and "crashes" before recording the result.
  await providerSend({ idempotencyKey: d.id, channel: d.channel, to: d.to_address, body: d.body });
  // Release the other claims normally so only our crashed one is left in 'sending'.
  for (const x of claimed) if (x.id !== d.id) await processDelivery(x);
  await sql`UPDATE deliveries SET lease_until = now() - interval '1 second' WHERE id = ${d.id}`; // lease expired
  await tick(); // reclaims it and sends again with the SAME idempotency key
  const rows = await sql`SELECT provider_msg_id FROM provider_outbox WHERE idempotency_key = ${d.id}`;
  expect(rows.length).toBe(1);
  const [after] = await sql`SELECT status, provider_msg_id, attempts FROM deliveries WHERE id = ${d.id}`;
  expect(after!.status).toBe("sent");
  expect(after!.provider_msg_id).toBe(rows[0]!.provider_msg_id);
  expect(after!.attempts).toBe(2);
});

test("quiet hours: a 22:00 IST payment is held until 08:00 IST", async () => {
  await setIst("2026-12-18T22:00");
  await enroll();
  await tick();
  const ds = await sql`SELECT status, held_reason, send_after FROM deliveries`;
  expect(ds.length).toBeGreaterThan(0);
  for (const d of ds) {
    expect(d.status).toBe("held");
    expect(d.held_reason).toBe("quiet_hours");
    expect(DateTime.fromJSDate(d.send_after).setZone("Asia/Kolkata").toFormat("yyyy-MM-dd HH:mm")).toBe("2026-12-19 08:00");
  }
  expect((await sql`SELECT count(*)::int AS n FROM provider_outbox`)[0]!.n).toBe(0);
  await setIst("2026-12-19T08:00");
  await tick();
  expect((await sql`SELECT count(*)::int AS n FROM provider_outbox`)[0]!.n).toBe(ds.length);
});

test("form submit cancels the held reminder (it never goes out at 08:00)", async () => {
  const { enrollmentId } = await enroll();
  await tick(); // onboarding link goes out at 10:00
  const [ob] = await sql`SELECT body FROM provider_outbox WHERE channel = 'whatsapp'`;
  const token = /\/form\/([\w-]+)/.exec(ob!.body)![1]!;

  await setIst("2026-12-18T21:00"); // reminder 1 was due at 14:00; now it's quiet hours
  await tick();
  const [held] = await sql`
    SELECT d.id, d.status FROM deliveries d JOIN messages m ON m.id = d.message_id
     WHERE m.template_key = 'form_reminder'`;
  expect(held!.status).toBe("held");

  const res = await app.request(`/api/form/${token}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ school: "DPS", city: "Gurgaon", examPrep: true, interests: ["math"], consent: true }),
  });
  expect(res.status).toBe(200);
  const [after] = await sql`SELECT status FROM deliveries WHERE id = ${held!.id}`;
  expect(after!.status).toBe("cancelled");
  const [e] = await sql`SELECT stage FROM enrollments WHERE id = ${enrollmentId}`;
  expect(e!.stage).toBe("AWAITING_FIRST_LOGIN");

  await setIst("2026-12-19T08:05");
  await tick();
  const reminders = await sql`SELECT 1 FROM provider_outbox WHERE body LIKE 'Reminder%' AND body LIKE '%form%'`;
  expect(reminders.length).toBe(0);
  // Form link is now "used"; a second submit gets 409.
  expect(((await (await app.request(`/api/form/${token}`)).json()) as any).status).toBe("used");
});

test("one big clock jump = ONE reminder, not a flood", async () => {
  const { enrollmentId } = await enroll();
  await tick();
  await clock.advance(3 * 24 * 60); // +3 days
  await tick();
  const [e] = await sql`SELECT reminders_sent FROM enrollments WHERE id = ${enrollmentId}`;
  expect(e!.reminders_sent).toBe(1);
  expect((await sql`SELECT count(*)::int AS n FROM messages WHERE template_key = 'form_reminder'`)[0]!.n).toBe(1);
});

test("phone ending 1111: WhatsApp fails (not on WhatsApp) -> falls back to SMS for a single-route reminder", async () => {
  await enroll({ phone: "+919800001111" });
  await tick();
  await setIst("2026-12-18T14:01"); // reminder 1 due at 14:00
  await tick(); await tick();
  const ds = await sql`
    SELECT d.channel, d.status FROM deliveries d JOIN messages m ON m.id = d.message_id
     WHERE m.template_key = 'form_reminder' ORDER BY d.created_at`;
  expect(ds.map((d) => `${d.channel}:${d.status}`)).toEqual(["sms:sent"]); // marked not_on_whatsapp earlier: SMS first now
  const [p] = await sql`SELECT phone_status FROM parents`;
  expect(p!.phone_status).toBe("not_on_whatsapp");
});

test("APK login: first login moves to IN_APP_ONBOARDING and returns a session", async () => {
  const { enrollmentId } = await enroll();
  await tick();
  const [ob] = await sql`SELECT body FROM provider_outbox WHERE channel = 'whatsapp'`;
  const token = /\/form\/([\w-]+)/.exec(ob!.body)![1]!;
  await app.request(`/api/form/${token}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ school: "DPS", city: "Gurgaon", examPrep: false, interests: [], consent: true }),
  });
  await tick();
  const [apk] = await sql`SELECT body FROM provider_outbox WHERE body LIKE '%/student?t=%' LIMIT 1`;
  const apkToken = /t=([\w-]+)/.exec(apk!.body)![1]!;
  expect(((await (await app.request(`/api/apk/${apkToken}`)).json()) as any).ok).toBe(true);
  const login: any = await (await app.request("/api/student/login", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ apkToken }),
  })).json();
  expect(login.sessionToken).toBeTruthy();
  expect(login.student.firstName).toBe("Aarav");
  const [e] = await sql`SELECT stage, first_login_at FROM enrollments WHERE id = ${enrollmentId}`;
  expect(e!.stage).toBe("IN_APP_ONBOARDING");
  expect(e!.first_login_at).toBeTruthy();
});

test("escalation: 3 reminders -> CRO call task -> 3 daily parent nudges -> stop (level 2)", async () => {
  const { enrollmentId } = await enroll();
  for (let i = 0; i < 80; i++) {
    const [e] = await sql`SELECT escalation_level FROM enrollments WHERE id = ${enrollmentId}`;
    if (e!.escalation_level === 2) break;
    await clock.jumpToNext();
  }
  const [e] = await sql`SELECT reminders_sent, nudges_sent, escalation_level, next_action_at FROM enrollments WHERE id = ${enrollmentId}`;
  expect(e).toMatchObject({ reminders_sent: 3, nudges_sent: 3, escalation_level: 2, next_action_at: null });
  const keys = await sql`SELECT template_key, count(*)::int AS n FROM messages GROUP BY 1 ORDER BY 1`;
  expect(Object.fromEntries(keys.map((k) => [k.template_key, k.n]))).toEqual({
    cro_escalation: 1, cro_form_reminder: 3, cro_new_student: 1, form_reminder: 3, onboarding_link: 1, parent_daily_nudge: 3,
  });
  // Every parent message went out inside 08:00-20:00 IST.
  const times = await sql`SELECT accepted_at FROM provider_outbox`;
  for (const t of times) {
    const h = DateTime.fromJSDate(t.accepted_at).setZone("Asia/Kolkata").hour;
    expect(h >= 8 && h < 20).toBe(true);
  }
});

test("held reminder + a big jump: still ONE reminder goes out, not the held one plus the next", async () => {
  await enroll();
  await tick();
  await setIst("2026-12-18T21:00"); // reminder 1 planned now, held to 08:00
  await tick();
  await setIst("2026-12-21T15:00"); // 3 days later, daytime: the held one is due AND reminder 2 looks due
  await tick();
  const sent = await sql`
    SELECT count(*)::int AS n FROM provider_outbox o JOIN deliveries d ON d.id = o.idempotency_key
      JOIN messages m ON m.id = d.message_id WHERE m.template_key = 'form_reminder'`;
  expect(sent[0]!.n).toBe(1);
});

// ---------- failure paths ----------
test("in-message fallback: WhatsApp 'not on WhatsApp' -> SMS for the same reminder", async () => {
  const { enrollmentId } = await enroll({ phone: "+919800001111", email: "" });
  const { manualResend } = await import("../src/engine");
  await manualResend(enrollmentId, "reminder", crypto.randomUUID(), "test"); // single route: WhatsApp first
  await tick(); await tick();
  const ds = await sql`
    SELECT d.channel, d.status FROM deliveries d JOIN messages m ON m.id = d.message_id
     WHERE m.template_key = 'form_reminder' ORDER BY d.created_at`;
  expect(ds.map((d) => `${d.channel}:${d.status}`)).toEqual(["whatsapp:failed", "sms:sent"]);
});

test("bounce: email accepted, bounced callback -> email_status bounced, message failed", async () => {
  await startEnrollment({
    source: "trial", sourceRef: "trial_bounce", actor: "test",
    student: { name: "Kabir Rao" }, parent: { name: "Meera Rao", email: "meera.bounce@example.com" },
  });
  await tick();
  await clock.advance(2);
  await tick();
  const [p] = await sql`SELECT email_status FROM parents`;
  expect(p!.email_status).toBe("bounced");
  const [m] = await sql`SELECT status FROM messages WHERE template_key = 'onboarding_link'`;
  expect(m!.status).toBe("failed");
});

test("transient failures: 3 attempts with backoff, then dead, then fallback to the next channel", async () => {
  await sql`INSERT INTO settings (id, data) VALUES (1, ${sql.json({ failureInjection: { whatsapp: 1, sms: 0, email: 0 } })})`;
  const { enrollmentId } = await enroll();
  const { manualResend } = await import("../src/engine");
  await manualResend(enrollmentId, "reminder", crypto.randomUUID(), "test");
  for (let i = 0; i < 6; i++) { await tick(); await clock.advance(20); }
  const ds = await sql`
    SELECT d.channel, d.status, d.attempts FROM deliveries d JOIN messages m ON m.id = d.message_id
     WHERE m.template_key = 'form_reminder' ORDER BY d.created_at`;
  expect(ds.map((d) => `${d.channel}:${d.status}:${d.attempts}`)).toEqual(["whatsapp:dead:3", "sms:delivered:1"]);
});

test("invalid number (…0000): phone marked invalid, email still delivers", async () => {
  await enroll({ phone: "+919800000000" });
  await tick();
  const [p] = await sql`SELECT phone_status FROM parents`;
  expect(p!.phone_status).toBe("invalid");
  expect((await sql`SELECT channel FROM provider_outbox WHERE to_address LIKE 'neha%'`).length).toBe(1);
});

test("webhook with null / empty optional notes is accepted", async () => {
  const res = await postWebhook(paymentBody("pay_nulls", { parent_email: null as any, grade: "", student_phone: null as any }));
  expect(res.status).toBe(200);
});

// ---------- pause = silence ----------
test("pause: the welcome link is held as 'paused' (not cancelled); resume sends it exactly once", async () => {
  const { pauseEnrollment, resumeEnrollment } = await import("../src/engine");
  const { enrollmentId } = await enroll();
  await pauseEnrollment(enrollmentId, "ops");
  await tick(); await tick();
  const held = await sql`SELECT status, held_reason FROM deliveries`;
  expect(held.length).toBe(3); // parent WhatsApp + parent email + CRO email
  for (const d of held) expect(`${d.status}:${d.held_reason}`).toBe("held:paused");
  expect((await sql`SELECT count(*)::int AS n FROM provider_outbox`)[0]!.n).toBe(0);
  await clock.jumpToNext(); // a paused-held delivery is not "next": nothing goes out
  expect((await sql`SELECT count(*)::int AS n FROM provider_outbox`)[0]!.n).toBe(0);

  await resumeEnrollment(enrollmentId, "ops");
  await tick(); await tick();
  const out = await sql`SELECT idempotency_key, count(*)::int AS n FROM provider_outbox GROUP BY 1`;
  expect(out.length).toBe(3);                 // every held delivery went out...
  for (const r of out) expect(r.n).toBe(1);   // ...exactly once
  const ev = await sql`SELECT type FROM enrollment_events WHERE enrollment_id = ${enrollmentId} AND type IN ('paused','held_paused','resumed') ORDER BY id`;
  expect(ev.map((e) => e.type)).toEqual(["paused", "held_paused", "resumed"]);
});

test("pause caught at send time: delivery parked once with one event; reminders are cancelled", async () => {
  const { enrollmentId } = await enroll();
  const { manualResend } = await import("../src/engine");
  await manualResend(enrollmentId, "reminder", crypto.randomUUID(), "test");
  await sql`UPDATE enrollments SET paused = true WHERE id = ${enrollmentId}`; // paused behind the engine's back
  await tick(); await tick(); await tick();
  const ds = await sql`
    SELECT m.template_key, d.status, d.held_reason FROM deliveries d JOIN messages m ON m.id = d.message_id ORDER BY m.template_key, d.channel`;
  for (const d of ds) {
    if (d.template_key === "form_reminder") expect(d.status).toBe("cancelled");
    else expect(`${d.status}:${d.held_reason}`).toBe("held:paused");
  }
  const ev = await sql`SELECT count(*)::int AS n FROM enrollment_events WHERE type = 'held_paused'`;
  expect(ev[0]!.n).toBe(3); // one per parked delivery, not one per tick
  expect((await sql`SELECT count(*)::int AS n FROM provider_outbox`)[0]!.n).toBe(0);
});

test("an old settings row with the removed croCallTaskAfterReminders key still parses (key stripped)", async () => {
  const { getSettings } = await import("../src/engine");
  await sql`INSERT INTO settings (id, data) VALUES (1, ${sql.json({ maxReminders: 5, escalation: { croCallTaskAfterReminders: 3, dailyParentNudges: 2 } })})`;
  const s = await getSettings();
  expect(s.maxReminders).toBe(5);
  expect(s.escalation).toEqual({ dailyParentNudges: 2 });
});

test("'all' routing: phone leg not on WhatsApp -> SMS fallback; message is delivered because a leg succeeded", async () => {
  await enroll({ phone: "+919822891111" });
  await tick(); await tick();
  await clock.advance(2); await tick();
  const ds = await sql`
    SELECT d.channel, d.status FROM deliveries d JOIN messages m ON m.id = d.message_id
     WHERE m.template_key = 'onboarding_link' ORDER BY d.channel`;
  expect(ds.map((d) => `${d.channel}:${d.status}`)).toEqual(["email:delivered", "sms:delivered", "whatsapp:failed"]);
  const [m] = await sql`SELECT status FROM messages WHERE template_key = 'onboarding_link'`;
  expect(m!.status).toBe("delivered");
  const [sms] = await sql`SELECT body FROM provider_outbox WHERE channel = 'sms'`;
  expect(sms!.body).toContain("/form/"); // the SMS carries the link
});

test("'all' routing: an INVALID phone gets no SMS fallback; email still delivers", async () => {
  await enroll({ phone: "+919800000000" });
  await tick(); await tick();
  const ds = await sql`
    SELECT d.channel FROM deliveries d JOIN messages m ON m.id = d.message_id WHERE m.template_key = 'onboarding_link' ORDER BY 1`;
  expect(ds.map((d) => d.channel)).toEqual(["email", "whatsapp"]);
});

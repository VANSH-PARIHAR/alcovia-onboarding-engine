// Seed: staff, settings, templates, question tree v1, and ~8 demo students with REAL history.
// WHY replay a timeline instead of inserting fake rows: every event, message, delivery, held send, fallback and
// escalation below was produced by the real engine (webhook → enrollment → ticks → reminders...). So the admin
// panel looks alive on first open, AND seeding doubles as an end-to-end smoke test of the whole pipeline.
// How: start the business clock 3 days in the past, then walk it forward in 30-minute ticks, doing the
// scripted "human" actions (parent submits the form, student logs in, answers...) at their moments.
import { DateTime } from "luxon";
import { sql } from "./db";
import { app } from "./app";
import { clock, tick, startEnrollment, pauseEnrollment, SettingsSchema } from "./engine";
import { defaultTree } from "./stage5/defaultTree";
import { sendDemoWebhook } from "./routes/admin";

const ZONE = "Asia/Kolkata";

// ---------- static data ----------
export const DEFAULT_SETTINGS = {
  timezone: "Asia/Kolkata", quietStart: "08:00", quietEnd: "20:00",
  reminderIntervalMinutes: 240, maxReminders: 3,
  escalation: { dailyParentNudges: 3 }, // the CRO call task fires once maxReminders are used up
  linkExpiryDays: 7, stuckAfterHours: 24,
  channels: {
    onboarding_link: { routing: "all", order: ["whatsapp", "email"] },
    form_reminder: { routing: "single", order: ["whatsapp", "sms", "email"] },
    apk_link: { routing: "all", order: ["whatsapp", "sms"] },
    apk_reminder: { routing: "single", order: ["whatsapp", "sms", "email"] },
    cro: { routing: "single", order: ["email"] },
    study_log_nudge: { routing: "single", order: ["whatsapp", "sms"] },
  },
  retry: { maxAttemptsPerChannel: 3, baseSeconds: 30, capSeconds: 900 },
  failureInjection: { whatsapp: 0, sms: 0, email: 0 },
  stage6: { enabled: true, studyLogDueBy: "19:00", parentAfterMissedDays: 2, croAfterMissedDays: 3 },
};

const STAFF = [
  { name: "Riya Malhotra", role: "admin", email: "riya.malhotra@alcovia.test", phone: "9810012345" },
  { name: "Neha Sharma", role: "cro", email: "neha.sharma@alcovia.test", phone: "9810023456" },
  { name: "Arjun Mehta", role: "cro", email: "arjun.mehta@alcovia.test", phone: "9810034567" },
  { name: "Pooja Iyer", role: "cro", email: "pooja.iyer@alcovia.test", phone: "9810045678" },
];

// key -> { whatsapp, sms, email }. Email's first line is "Subject: ...". Warm, short, Indian English.
const T: Record<string, { whatsapp: string; sms: string; email: string }> = {
  onboarding_link: {
    whatsapp: "Namaste {{parentName}} 🙏 Welcome to Alcovia! We're so glad {{studentFirstName}} is joining us. Please fill this 2-minute form to get started: {{link}}",
    sms: "Welcome to Alcovia, {{parentName}}! Please fill {{studentFirstName}}'s 2-min onboarding form: {{link}}",
    email: "Subject: Welcome to Alcovia, {{studentFirstName}} is in!\n\nDear {{parentName}},\n\nWelcome to the Alcovia family! To set up {{studentFirstName}}'s mentorship, please fill this short form (about 2 minutes):\n{{link}}\n\nThe link is valid for 7 days. Reply to this email if you need any help.\n\nWarm regards,\nTeam Alcovia",
  },
  form_reminder: {
    whatsapp: "Hi {{parentName}}, a gentle reminder 🙂 {{studentFirstName}}'s Alcovia form is still pending. It takes just 2 minutes: {{link}}",
    sms: "Reminder: {{studentFirstName}}'s Alcovia form is pending. 2 mins: {{link}}",
    email: "Subject: Reminder: {{studentFirstName}}'s Alcovia form\n\nDear {{parentName}},\n\nJust a gentle reminder (#{{reminderNumber}}) to fill {{studentFirstName}}'s onboarding form so we can match a mentor:\n{{link}}\n\nWarm regards,\nTeam Alcovia",
  },
  cro_new_student: {
    whatsapp: "New student: {{studentName}} (parent {{parentName}}) has been assigned to you, {{croName}}. The onboarding link has gone out.",
    sms: "New Alcovia student {{studentName}} assigned to you. Onboarding link sent to {{parentName}}.",
    email: "Subject: New student assigned: {{studentName}}\n\nHi {{croName}},\n\n{{studentName}} has just enrolled and is assigned to you. The onboarding link has been sent to {{parentName}}. No action needed unless they get stuck; we'll tell you if they do.\n\nAlcovia Onboarding",
  },
  cro_form_reminder: {
    whatsapp: "FYI {{croName}}: reminder #{{reminderNumber}} sent to {{parentName}} for {{studentName}}'s form.",
    sms: "FYI: reminder #{{reminderNumber}} sent for {{studentName}}'s form.",
    email: "Subject: Reminder #{{reminderNumber}} sent: {{studentName}}\n\nHi {{croName}},\n\nWe sent reminder #{{reminderNumber}} to {{parentName}} to fill {{studentName}}'s form. If you know the family, a quick personal nudge helps.\n\nAlcovia Onboarding",
  },
  apk_link: {
    whatsapp: "Thank you {{parentName}}! 🎉 Here's the Alcovia app for {{studentFirstName}}. Install it and sign in: {{link}}",
    sms: "Alcovia app for {{studentFirstName}}: install and sign in here {{link}}",
    email: "Subject: {{studentFirstName}}'s Alcovia app is ready\n\nDear {{parentName}},\n\nThank you for filling the form! Please help {{studentFirstName}} install the Alcovia app and sign in:\n{{link}}\n\nWarm regards,\nTeam Alcovia",
  },
  apk_reminder: {
    whatsapp: "Hi {{parentName}}, {{studentFirstName}} hasn't signed into the Alcovia app yet. Here's the link again 📱 {{link}}",
    sms: "Reminder: {{studentFirstName}} hasn't signed into Alcovia yet. App: {{link}}",
    email: "Subject: Reminder: {{studentFirstName}}'s Alcovia app\n\nDear {{parentName}},\n\n{{studentFirstName}} hasn't signed into the Alcovia app yet (reminder #{{reminderNumber}}). Here's the link again:\n{{link}}\n\nWarm regards,\nTeam Alcovia",
  },
  cro_apk_reminder: {
    whatsapp: "FYI {{croName}}: {{studentName}} hasn't logged into the app yet; reminder #{{reminderNumber}} sent.",
    sms: "FYI: {{studentName}} not logged in yet; reminder #{{reminderNumber}} sent.",
    email: "Subject: {{studentName}} hasn't logged in yet\n\nHi {{croName}},\n\n{{studentName}} hasn't logged into the app yet. We sent reminder #{{reminderNumber}} to {{parentName}}.\n\nAlcovia Onboarding",
  },
  cro_escalation: {
    whatsapp: "⚠️ {{croName}}, please call {{parentName}}: {{studentName}} is stuck at \"{{stage}}\" after all reminders.",
    sms: "Please call {{parentName}}: {{studentName}} stuck at {{stage}} after all reminders.",
    email: "Subject: Call needed: {{studentName}} is stuck\n\nHi {{croName}},\n\n{{studentName}} is still at \"{{stage}}\" after all automatic reminders. Please give {{parentName}} a call today. We'll keep sending one gentle daily nudge meanwhile.\n\nAlcovia Onboarding",
  },
  parent_daily_nudge: {
    whatsapp: "Hi {{parentName}}, we're holding {{studentFirstName}}'s mentor slot 🙂 Just one step left: {{link}}",
    sms: "{{studentFirstName}}'s Alcovia mentor slot is waiting. One step left: {{link}}",
    email: "Subject: {{studentFirstName}}'s mentor slot is waiting\n\nDear {{parentName}},\n\nWe're holding {{studentFirstName}}'s mentor slot. Just one step left:\n{{link}}\n\nWarm regards,\nTeam Alcovia",
  },
  study_log_nudge_student: {
    whatsapp: "Hey {{studentFirstName}} 👋 How did today's study go? Log it in the Alcovia app. Even 2 lines count!",
    sms: "Hi {{studentFirstName}}, don't forget today's study log in the Alcovia app!",
    email: "Subject: Today's study log\n\nHi {{studentFirstName}},\n\nHow did studying go today? Take a minute to log it in the Alcovia app. Even two lines count!\n\nTeam Alcovia",
  },
  study_log_nudge_parent: {
    whatsapp: "Hi {{parentName}}, {{studentFirstName}} hasn't logged study for {{daysMissed}} days. A gentle word from you would help 🙂",
    sms: "{{studentFirstName}} hasn't logged study on Alcovia for {{daysMissed}} days.",
    email: "Subject: {{studentFirstName}} missed {{daysMissed}} study logs\n\nDear {{parentName}},\n\n{{studentFirstName}} hasn't logged study in the Alcovia app for {{daysMissed}} days. A gentle word from you usually helps.\n\nWarm regards,\nTeam Alcovia",
  },
  cro_inactivity: {
    whatsapp: "{{croName}}, {{studentName}} has missed study logs for {{daysMissed}} days in a row. Student and parent were nudged.",
    sms: "{{studentName}}: no study logs for {{daysMissed}} days. Please check in.",
    email: "Subject: Inactive: {{studentName}} ({{daysMissed}} days without a study log)\n\nHi {{croName}},\n\n{{studentName}} hasn't logged study for {{daysMissed}} days in a row. We've already nudged the student and {{parentName}}. A short check-in call is suggested.\n\nAlcovia Engagement",
  },
};

// ---------- base seed ----------
export async function seedBase() {
  const settings = SettingsSchema.parse(DEFAULT_SETTINGS); // fail loudly if the defaults drift from the schema
  await sql`INSERT INTO settings (id, data, updated_by) VALUES (1, ${sql.json(settings as never)}, 'seed')
            ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data`;
  for (const s of STAFF) await sql`INSERT INTO staff (name, role, email, phone) VALUES (${s.name}, ${s.role}, ${s.email}, ${s.phone})`;
  for (const [key, byCh] of Object.entries(T)) {
    for (const [channel, body] of Object.entries(byCh)) {
      await sql`INSERT INTO templates (key, channel, body) VALUES (${key}, ${channel}, ${body})
                ON CONFLICT (key, channel) DO UPDATE SET body = EXCLUDED.body`;
    }
  }
  await sql`INSERT INTO question_trees (tree, created_by) VALUES (${sql.json(defaultTree as never)}, 'seed')`;
}

// ---------- demo timeline helpers ----------
async function api(path: string, body?: unknown, token?: string) {
  const res = await app.request(path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as any;
  if (!res.ok) throw new Error(`${path} → ${res.status} ${JSON.stringify(json)}`);
  return json;
}

// Links are never stored in plain text (only their hash), so we read them back from the message the parent "received".
async function latestToken(enrollmentId: string, kind: "form" | "apk"): Promise<string> {
  const re = kind === "form" ? /\/form\/([A-Za-z0-9_-]{20,})/ : /student\?t=([A-Za-z0-9_-]{20,})/;
  const rows = await sql`
    SELECT coalesce(m.bodies::text, '') || ' ' || coalesce(string_agg(d.body, ' '), '') AS text
    FROM messages m LEFT JOIN deliveries d ON d.message_id = m.id
    WHERE m.enrollment_id = ${enrollmentId} GROUP BY m.id ORDER BY m.created_at DESC`;
  for (const r of rows) { const m = re.exec(r.text as string); if (m) return m[1]!; }
  throw new Error(`no ${kind} link found for ${enrollmentId}`);
}

async function submitForm(id: string, extra: { studentPhone?: string; examPrep: boolean; interests: string[]; school: string; city: string }) {
  await api(`/api/form/${await latestToken(id, "form")}`, { ...extra, consent: true });
}
async function login(id: string): Promise<string> {
  const apk = await latestToken(id, "apk");
  await api(`/api/apk/${apk}`);
  return (await api("/api/student/login", { apkToken: apk })).sessionToken as string;
}
// Answers questions through the real student API. `pick` maps questionId -> answer; `stopAfter` leaves it half-done.
async function answer(session: string, pick: Record<string, unknown>, stopAfter = Infinity) {
  let st = await api("/api/student/onboarding", undefined, session);
  for (let n = 0; !st.done && n < stopAfter; n++) {
    const q = st.question;
    const a = q.id in pick ? pick[q.id] : q.type === "multi" ? [q.options[0].value] : q.type === "scale" ? 3 : q.type === "text" ? "Not sure yet" : q.options[0].value;
    st = await api("/api/student/onboarding/answer", { questionId: q.id, answer: a }, session);
  }
}

async function businessNow() { return DateTime.fromJSDate(await clock.now()).setZone(ZONE); }
async function advanceTo(target: DateTime) {
  const mins = target.diff(await businessNow(), "minutes").minutes;
  if (mins > 0) await clock.advance(mins);
}

type Ev = { at: DateTime; what: string; run: () => Promise<void> };

// ---------- the demo story (8 students, every stage, every failure mode) ----------
export async function seedDemo(log = console.log) {
  const realNow = DateTime.now().setZone(ZONE);
  const day = (d: number, hhmm: string) => {
    const [h, m] = hhmm.split(":").map(Number);
    return realNow.minus({ days: d }).set({ hour: h!, minute: m!, second: 0, millisecond: 0 });
  };
  const start = day(3, "09:30");
  // The world begins 3 days ago. Safe: the tables were just truncated, so nothing can become "due twice".
  await sql`UPDATE app_clock SET offset_seconds = ${Math.round(start.diff(DateTime.now(), "seconds").seconds)} WHERE id = 1`;

  const cros = await sql<{ id: string; name: string }[]>`SELECT id, name FROM staff WHERE role = 'cro' ORDER BY name`;
  const ids: Record<string, string> = {};
  const sessions: Record<string, string> = {};
  const pay = async (key: string, b: Parameters<typeof sendDemoWebhook>[0], times = 1) => {
    const r = await sendDemoWebhook(b, times);
    if (!r.enrollmentId) throw new Error(`webhook for ${b.studentName} did not enroll: ${JSON.stringify(r.results)}`);
    ids[key] = r.enrollmentId;
  };
  const trial = async (key: string, b: { name: string; grade: number; parent: string; phone: string; email: string; cro: number }) => {
    const r = await startEnrollment({
      source: "trial", sourceRef: `seed-trial-${key}`, student: { name: b.name, grade: b.grade },
      parent: { name: b.parent, phone: b.phone, email: b.email }, croId: cros[b.cro % cros.length]!.id, actor: "Riya Malhotra (admin)",
    });
    ids[key] = r.enrollmentId;
  };

  const events: Ev[] = [
    // 1. Aarav: the happy path. Paid, form, app, onboarding, ACTIVE, logs study every evening.
    { at: day(3, "10:00"), what: "Aarav pays", run: () => pay("aarav", { studentName: "Aarav Kapoor", grade: 9, parentName: "Sunita Kapoor", parentPhone: "9876543210", parentEmail: "sunita.kapoor@example.com", studentPhone: "9876501234" }) },
    { at: day(3, "11:10"), what: "Aarav's parent submits the form", run: () => submitForm(ids.aarav!, { studentPhone: "9876501234", examPrep: true, interests: ["science", "coding"], school: "DPS R.K. Puram", city: "New Delhi" }) },
    { at: day(3, "16:30"), what: "Aarav logs in + onboards", run: async () => {
      sessions.aarav = await login(ids.aarav!);
      await answer(sessions.aarav, { grade: "9", exam_prep: "yes", which_exam: "jee", exam_year: "later", interests: ["science", "coding"], study_hours: 4, mentor_hope: "I want help planning for JEE without giving up robotics club." });
    } },
    // 2. Diya: parent's number isn't on WhatsApp (ends 1111) → falls back to SMS. Active, but never logs study → Stage 6 escalates.
    { at: day(3, "10:30"), what: "Diya pays", run: () => pay("diya", { studentName: "Diya Nair", grade: 8, parentName: "Rajesh Nair", parentPhone: "9845011111", parentEmail: "rajesh.nair@example.com", studentPhone: "9845022222" }) },
    { at: day(3, "13:00"), what: "Diya's form", run: () => submitForm(ids.diya!, { studentPhone: "9845022222", examPrep: false, interests: ["sports", "arts"], school: "Chinmaya Vidyalaya", city: "Kochi" }) },
    { at: day(3, "18:00"), what: "Diya onboards", run: async () => {
      sessions.diya = await login(ids.diya!);
      await answer(sessions.diya, { grade: "8", exam_prep: "no", interests: ["sports", "arts"], sport: "badminton", activity_hours: "3to7", study_hours: 2, study_struggle: "phone", mentor_hope: "Balancing badminton practice and school." });
    } },
    // 3. Kabir: parent's phone ends 0000 → invalid number (permanent). Email still works, but nobody fills the form → reminders → CRO escalation.
    { at: day(3, "11:00"), what: "Kabir pays", run: () => pay("kabir", { studentName: "Kabir Singh", grade: 7, parentName: "Harpreet Singh", parentPhone: "9811000000", parentEmail: "harpreet.singh@example.com" }) },
    // 4. Ishaan: trial; parent's email bounces. Form done, logged in, then stopped halfway through onboarding (stuck past SLA).
    { at: day(2, "12:00"), what: "Ishaan trial", run: () => trial("ishaan", { name: "Ishaan Verma", grade: 10, parent: "Meenakshi Verma", phone: "9898989898", email: "meenakshi.bounce@example.com", cro: 1 }) },
    { at: day(2, "15:00"), what: "Ishaan's form", run: () => submitForm(ids.ishaan!, { studentPhone: "9898900001", examPrep: true, interests: ["entrepreneurship"], school: "Kendriya Vidyalaya", city: "Lucknow" }) },
    { at: day(2, "17:30"), what: "Ishaan starts onboarding", run: async () => {
      sessions.ishaan = await login(ids.ishaan!);
      await answer(sessions.ishaan, { grade: "10", exam_prep: "yes", which_exam: "neet" }, 3);
    } },
    // 5. Ananya: form done yesterday, hasn't logged into the app → APK reminders running.
    { at: day(1, "16:00"), what: "Ananya pays", run: () => pay("ananya", { studentName: "Ananya Reddy", grade: 9, parentName: "Lakshmi Reddy", parentPhone: "9849012345", parentEmail: "lakshmi.reddy@example.com" }) },
    { at: day(1, "17:15"), what: "Ananya's form", run: () => submitForm(ids.ananya!, { studentPhone: "9849054321", examPrep: true, interests: ["science"], school: "Oakridge International", city: "Hyderabad" }) },
    // 6. Vihaan: trial, paused by the admin (family travelling).
    { at: day(1, "18:00"), what: "Vihaan trial", run: () => trial("vihaan", { name: "Vihaan Joshi", grade: 6, parent: "Amit Joshi", phone: "9822012345", email: "amit.joshi@example.com", cro: 2 }) },
    { at: day(1, "19:00"), what: "Vihaan paused", run: () => pauseEnrollment(ids.vihaan!, "Pooja Iyer (CRO): family travelling till the 26th") },
    // 7. Meera: today, partway through in-app onboarding.
    { at: realNow.minus({ hours: 5 }), what: "Meera pays", run: () => pay("meera", { studentName: "Meera Pillai", grade: 8, parentName: "Anjali Pillai", parentPhone: "9895012345", parentEmail: "anjali.pillai@example.com", studentPhone: "9895054321" }) },
    { at: realNow.minus({ hours: 4 }), what: "Meera's form", run: () => submitForm(ids.meera!, { studentPhone: "9895054321", examPrep: false, interests: ["entrepreneurship", "writing"], school: "St. Mary's School", city: "Pune" }) },
    { at: realNow.minus({ hours: 3 }), what: "Meera answers 3 questions", run: async () => {
      sessions.meera = await login(ids.meera!);
      await answer(sessions.meera, { grade: "8", exam_prep: "no", interests: ["entrepreneurship", "writing"] }, 3);
    } },
    // A forged webhook (bad signature): stored, rejected, and shown in Needs attention.
    { at: realNow.minus({ hours: 2 }), what: "forged webhook", run: async () => {
      await sendDemoWebhook({ studentName: "Test Hacker", grade: 9, parentName: "Nobody", parentPhone: "9000000001", parentEmail: "x@example.com" }, 1, true);
    } },
    // 8. Rohan: just paid; Razorpay retried the webhook 3× → one enrollment (idempotency).
    { at: realNow.minus({ minutes: 40 }), what: "Rohan pays (webhook ×3)", run: () => pay("rohan", { studentName: "Rohan Gupta", grade: 10, parentName: "Sanjay Gupta", parentPhone: "9811234567", parentEmail: "sanjay.gupta@example.com" }, 3) },
  ];
  // Aarav logs study every evening (so Stage 6 leaves him alone); Diya never does.
  for (const d of [3, 2, 1, 0]) {
    events.push({ at: day(d, "18:30"), what: `Aarav study log (-${d}d)`, run: async () => {
      await api("/api/student/study-log", { note: ["Revised electrostatics", "Did 20 JEE MCQs", "Read chapter 4 of Physics", "Mock test + analysis"][d] }, sessions.aarav);
    } });
  }

  const end = DateTime.now().setZone(ZONE);
  // only what has already happened by now (at 09:00 the "today 18:30" log is still in the future)
  const due = events.filter((e) => e.at < end).sort((a, b) => a.at.toMillis() - b.at.toMillis());
  // Walk time forward in 30-minute ticks, running each scripted action at its moment.
  const step = async (target: DateTime) => {
    for (let t = (await businessNow()).plus({ minutes: 30 }); t < target; t = t.plus({ minutes: 30 })) {
      await advanceTo(t); await tick();
    }
    await advanceTo(target); await tick();
  };
  for (const e of due) {
    await step(e.at);
    await e.run();
    await tick();
    log(`  ${e.at.toFormat("ccc HH:mm")}  ${e.what}`);
  }
  await step(DateTime.now().setZone(ZONE));
  // Land exactly on real time: offset 0, so the demo starts at "now".
  await sql`UPDATE app_clock SET offset_seconds = greatest(offset_seconds, 0) WHERE id = 1`;
  await tick();
  return { students: Object.keys(ids).length };
}

// Truncate everything except the migration log and the single-row clock/heartbeat tables, then seed.
export async function resetAndSeed(log = console.log) {
  const tables = await sql<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_migrations', 'app_clock', 'worker_heartbeat')`;
  await sql.unsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`);
  await sql`UPDATE app_clock SET offset_seconds = 0 WHERE id = 1`;
  await seedBase();
  const r = await seedDemo(log);
  return r;
}

if (import.meta.main) {
  const t0 = Date.now();
  await seedBase();
  console.log("seeded staff, settings, templates, question tree v1; replaying the demo timeline:");
  const r = await seedDemo();
  console.log(`seeded ${r.students} demo students in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  await sql.end();
  process.exit(0);
}

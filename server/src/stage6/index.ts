// Stage 6 (ongoing engagement): ONE working rule, "daily study log missing".
//   Each day after studyLogDueBy IST, an ACTIVE student with no log for today gets:
//     missed day 1+                     → a nudge to the student (or to the parent if we have no student phone)
//     missed >= parentAfterMissedDays   → also a nudge to the parent
//     missed >= croAfterMissedDays      → also a task for the CRO (cro_inactivity) with context
// It reuses the onboarding send pipeline, so quiet hours, retries, fallbacks and the outbox all apply for free.
// Dedupe key = enr:{id}:log:{date}:{step}, so however many ticks run in a day, each step is sent at most once per day.
import { DateTime } from "luxon";
import { sql } from "../db";
import { registerTickHook, getSettings, enqueueMessage } from "../engine";

const ZONE = "Asia/Kolkata";

/** Today's date in IST for a business instant. Study logs are keyed by the IST calendar day. */
export function istDate(now: Date): string {
  return DateTime.fromJSDate(now).setZone(ZONE).toISODate()!;
}

export async function runStudyLogRule(now: Date): Promise<number> {
  const settings = await getSettings();
  const cfg = settings.stage6;
  if (!cfg?.enabled) return 0;

  const local = DateTime.fromJSDate(now).setZone(ZONE);
  const [h, m] = cfg.studyLogDueBy.split(":").map(Number);
  // Before the due time, today isn't "missed" yet. Nothing to do.
  if (local < local.set({ hour: h!, minute: m!, second: 0, millisecond: 0 })) return 0;
  const today = local.toISODate()!;

  // daysMissed = consecutive IST days up to today with no log, counted from the first full day after onboarding.
  // Done in SQL so it's one query for every student, not one per student.
  const rows = await sql<{
    enrollment_id: string; student_id: string; student_name: string; student_phone: string | null;
    parent_id: string; parent_name: string; cro_id: string | null; cro_name: string | null; days_missed: number;
  }[]>`
    SELECT e.id AS enrollment_id, st.id AS student_id, st.name AS student_name, st.phone AS student_phone,
           p.id AS parent_id, p.name AS parent_name, c.id AS cro_id, c.name AS cro_name,
           (${today}::date - greatest(
              coalesce((SELECT max(l.log_date) FROM study_logs l WHERE l.student_id = st.id), '-infinity'::date),
              (e.onboarded_at AT TIME ZONE ${ZONE})::date))::int AS days_missed
    FROM enrollments e
    JOIN students st ON st.id = e.student_id
    JOIN parents p ON p.student_id = st.id
    LEFT JOIN staff c ON c.id = st.cro_id
    WHERE e.stage = 'ACTIVE' AND NOT e.paused AND e.closed_at IS NULL AND e.onboarded_at IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM study_logs l WHERE l.student_id = st.id AND l.log_date = ${today}::date)`;

  let queued = 0;
  for (const r of rows) {
    if (r.days_missed < 1) continue; // onboarded today: their first full day is tomorrow
    const vars = {
      studentName: r.student_name, studentFirstName: r.student_name.split(" ")[0]!,
      parentName: r.parent_name, croName: r.cro_name ?? "", daysMissed: String(r.days_missed), stage: "ACTIVE",
    };
    const base = `enr:${r.enrollment_id}:log:${today}`;
    await sql.begin(async (tx) => {
      const sends: Parameters<typeof enqueueMessage>[1][] = [];
      // Day 1: the student. No student phone → the parent gets it instead (we never just skip silently).
      if (r.student_phone) {
        sends.push({ enrollmentId: r.enrollment_id, recipientType: "student", recipientId: r.student_id, templateKey: "study_log_nudge_student", channelKey: "study_log_nudge", dedupeKey: `${base}:student`, vars });
      }
      if (!r.student_phone || r.days_missed >= cfg.parentAfterMissedDays) {
        sends.push({ enrollmentId: r.enrollment_id, recipientType: "parent", recipientId: r.parent_id, templateKey: "study_log_nudge_parent", channelKey: "study_log_nudge", dedupeKey: `${base}:parent`, vars });
      }
      if (r.days_missed >= cfg.croAfterMissedDays && r.cro_id) {
        sends.push({ enrollmentId: r.enrollment_id, recipientType: "cro", recipientId: r.cro_id, templateKey: "cro_inactivity", channelKey: "cro", dedupeKey: `${base}:cro`, vars });
      }
      const sent: string[] = [];
      for (const s of sends) {
        const { messageId } = await enqueueMessage(tx, s);
        if (messageId) sent.push(s.recipientType); // null = already sent today (dedupe hit)
      }
      if (sent.length) {
        queued += sent.length;
        await tx`INSERT INTO enrollment_events (enrollment_id, type, actor, reason, payload)
                 VALUES (${r.enrollment_id}, 'study_log_missed', 'stage6',
                         ${`No study log for ${r.days_missed} day(s); nudged ${sent.join(", ")}`},
                         ${tx.json({ date: today, daysMissed: r.days_missed, nudged: sent })})`;
      }
    });
  }
  return queued;
}

// Registered once when this module is first imported (routes/student.ts imports it, and app.ts imports that).
registerTickHook(async (now) => { await runStudyLogRule(now); });

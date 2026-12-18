// The planner decides WHAT to send next for enrollments that are due (next_action_at <= app_now()).
// Per due enrollment it does exactly ONE step, then sets next_action_at in the future.
// WHY one step: if the clock jumps 3 days at once, the parent gets ONE reminder, not a flood of 18.
import { sql } from "../db";
import { getSettings, windowOf } from "./settings";
import { enqueueMessage } from "./enqueue";
import { nextAllowed } from "./quietHours";
import { mintToken, formLink, apkLink } from "./tokens";
import { logEvent } from "./events";
import { clock } from "./clock";

/** A fresh link for a reminder (each reminder carries a new 7-day link; old links stay valid). */
export async function freshLink(tx: any, enrollmentId: string, stage: string, expiryDays: number) {
  return stage === "AWAITING_FORM"
    ? formLink(await mintToken(tx, enrollmentId, "form", expiryDays))
    : apkLink(await mintToken(tx, enrollmentId, "apk", expiryDays));
}

export async function planDue(): Promise<{ reminders: number; escalations: number; nudges: number }> {
  const stats = { reminders: 0, escalations: 0, nudges: 0 };
  const due = await sql`
    SELECT id FROM enrollments
     WHERE paused = false AND closed_at IS NULL AND next_action_at <= app_now()
       AND stage IN ('AWAITING_FORM', 'AWAITING_FIRST_LOGIN')
     ORDER BY next_action_at LIMIT 100`;
  for (const { id } of due) {
    try {
      const step = await sql.begin((tx: any) => planOne(tx, id));
      if (step) stats[step]++;
    } catch (e) {
      console.error("[planner] enrollment", id, e); // one bad row must not stop the others
    }
  }
  return stats;
}

async function planOne(tx: any, id: string): Promise<"reminders" | "escalations" | "nudges" | null> {
  // Lock the row and RE-CHECK it is still due (another tick may have just handled it).
  const [e] = await tx`
    SELECT e.*, s.cro_id, p.id AS parent_id
      FROM enrollments e JOIN students s ON s.id = e.student_id
      LEFT JOIN parents p ON p.student_id = s.id
     WHERE e.id = ${id} AND e.paused = false AND e.next_action_at <= app_now()
       AND e.stage IN ('AWAITING_FORM', 'AWAITING_FIRST_LOGIN')
     FOR UPDATE OF e SKIP LOCKED`;
  if (!e) return null;
  const s = await getSettings(tx);
  const now = await clock.now(tx);
  // The next step is counted from when a message can actually go out (quiet hours push it to 08:00).
  const sendAt = nextAllowed(now, windowOf(s));
  const after = (minutes: number) => new Date(sendAt.getTime() + minutes * 60_000).toISOString();
  const stage: string = e.stage;
  const form = stage === "AWAITING_FORM";

  // 1) Normal reminders: parent + CRO, up to maxReminders.
  if (e.escalation_level === 0 && e.reminders_sent < s.maxReminders) {
    const n = e.reminders_sent + 1;
    const link = await freshLink(tx, id, stage, s.linkExpiryDays);
    if (e.parent_id) {
      await enqueueMessage(tx, {
        enrollmentId: id, recipientType: "parent", recipientId: e.parent_id,
        templateKey: form ? "form_reminder" : "apk_reminder", channelKey: form ? "form_reminder" : "apk_reminder",
        dedupeKey: `${id}:${stage}:reminder:${n}`, vars: { link, reminderNumber: String(n) }, stageBound: true,
      });
    }
    if (e.cro_id) {
      await enqueueMessage(tx, {
        enrollmentId: id, recipientType: "cro", recipientId: e.cro_id,
        templateKey: form ? "cro_form_reminder" : "cro_apk_reminder", channelKey: "cro",
        dedupeKey: `${id}:${stage}:cro_reminder:${n}`, vars: { reminderNumber: String(n) }, stageBound: true,
      });
    }
    await tx`UPDATE enrollments SET reminders_sent = ${n}, next_action_at = ${after(s.reminderIntervalMinutes)} WHERE id = ${id}`;
    await logEvent(tx, id, "reminder_planned", { reason: `reminder ${n} of ${s.maxReminders}`, payload: { n } });
    return "reminders";
  }

  // 2) Reminders ran out: create a CRO call task (a human takes over), then daily parent nudges.
  if (e.escalation_level === 0) {
    if (e.cro_id) {
      await enqueueMessage(tx, {
        enrollmentId: id, recipientType: "cro", recipientId: e.cro_id,
        templateKey: "cro_escalation", channelKey: "cro", dedupeKey: `${id}:${stage}:escalation`, stageBound: true,
      });
    }
    const more = s.escalation.dailyParentNudges > 0;
    await tx`
      UPDATE enrollments SET escalation_level = ${more ? 1 : 2}, escalated_at = app_now(),
             next_action_at = ${more ? after(24 * 60) : null}
       WHERE id = ${id}`;
    await logEvent(tx, id, "escalated", { reason: `no progress after ${e.reminders_sent} reminders: CRO call task created` });
    return "escalations";
  }

  // 3) Daily parent nudges, then stop: escalation_level 2 = automation gave up, a human must act.
  const k = e.nudges_sent + 1;
  if (e.parent_id) {
    await enqueueMessage(tx, {
      enrollmentId: id, recipientType: "parent", recipientId: e.parent_id,
      templateKey: "parent_daily_nudge", channelKey: form ? "form_reminder" : "apk_reminder",
      dedupeKey: `${id}:${stage}:nudge:${k}`, vars: { link: await freshLink(tx, id, stage, s.linkExpiryDays) }, stageBound: true,
    });
  }
  const last = k >= s.escalation.dailyParentNudges;
  await tx`
    UPDATE enrollments SET nudges_sent = ${k}, escalation_level = ${last ? 2 : 1},
           next_action_at = ${last ? null : after(24 * 60)}
     WHERE id = ${id}`;
  await logEvent(tx, id, last ? "automation_stopped" : "nudge_planned", {
    reason: last ? `last daily nudge (${k}) sent: needs a human` : `daily nudge ${k}`,
  });
  return "nudges";
}

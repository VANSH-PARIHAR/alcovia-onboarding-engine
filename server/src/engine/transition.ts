// The ONLY way a stage changes. A guarded UPDATE ... WHERE stage = $from:
// if two things race (a form submit and an admin action), exactly one wins and the other gets `false`.
// The event row is written in the same transaction, so the timeline can never disagree with the stage.
import { getSettings } from "./settings";
import { nextAllowed } from "./quietHours";
import { windowOf } from "./settings";
import { clock } from "./clock";
import { logEvent } from "./events";

export type Stage = "AWAITING_FORM" | "AWAITING_FIRST_LOGIN" | "IN_APP_ONBOARDING" | "ACTIVE";
// Stages where the planner chases someone with reminders.
export const REMINDER_STAGES: Stage[] = ["AWAITING_FORM", "AWAITING_FIRST_LOGIN"];

/** When the planner should first look at an enrollment that just entered a reminder stage. */
export async function firstActionAt(tx: any, stage: string): Promise<Date | null> {
  if (!REMINDER_STAGES.includes(stage as Stage)) return null;
  const s = await getSettings(tx);
  // Count the interval from when a message can actually go out (a 22:00 signup waits for 08:00).
  const base = nextAllowed(await clock.now(tx), windowOf(s));
  return new Date(base.getTime() + s.reminderIntervalMinutes * 60_000);
}

export async function transition(tx: any, enrollmentId: string, from: Stage, to: Stage, actor: string, reason: string): Promise<boolean> {
  const next = await firstActionAt(tx, to);
  const rows = await tx`
    UPDATE enrollments SET
      stage = ${to}, stage_entered_at = app_now(),
      reminders_sent = 0, nudges_sent = 0, escalation_level = 0, escalated_at = NULL, -- reminders are per stage
      next_action_at = ${next ? next.toISOString() : null},
      form_submitted_at = CASE WHEN ${to} = 'AWAITING_FIRST_LOGIN' THEN coalesce(form_submitted_at, app_now()) ELSE form_submitted_at END,
      first_login_at    = CASE WHEN ${to} = 'IN_APP_ONBOARDING'    THEN coalesce(first_login_at, app_now())    ELSE first_login_at END,
      onboarded_at      = CASE WHEN ${to} = 'ACTIVE'               THEN coalesce(onboarded_at, app_now())      ELSE onboarded_at END
    WHERE id = ${enrollmentId} AND stage = ${from}
    RETURNING id`;
  if (rows.length === 0) return false; // someone else already moved it: no event, no side effects
  await logEvent(tx, enrollmentId, "stage_changed", { actor, reason, from, to });
  // Reminders that belonged to the old stage must never go out now (e.g. a held 08:00 form reminder).
  await cancelStageBound(tx, enrollmentId, `stage moved to ${to}`);
  return true;
}

/** Cancel unsent deliveries of reminder messages that no longer apply. */
export async function cancelStageBound(tx: any, enrollmentId: string, reason: string) {
  const cancelled = await tx`
    UPDATE deliveries d SET status = 'cancelled', last_error = ${reason}, updated_at = app_now()
      FROM messages m
     WHERE d.message_id = m.id AND m.enrollment_id = ${enrollmentId} AND m.stage IS NOT NULL
       AND d.status IN ('queued', 'held')
    RETURNING d.message_id`;
  const ids = [...new Set(cancelled.map((r: any) => r.message_id))];
  if (ids.length) {
    // A message is cancelled only if none of its deliveries got out.
    await tx`
      UPDATE messages m SET status = 'cancelled', reason = ${reason}
       WHERE m.id = ANY(${ids}::uuid[])
         AND NOT EXISTS (SELECT 1 FROM deliveries d WHERE d.message_id = m.id AND d.status NOT IN ('cancelled'))`;
    await logEvent(tx, enrollmentId, "reminders_cancelled", { reason, payload: { messages: ids.length } });
  }
}

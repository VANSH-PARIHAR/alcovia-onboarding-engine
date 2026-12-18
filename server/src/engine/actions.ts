// Admin actions on one enrollment: pause, resume, manual resend; and Stage 5's "onboarding done".
import { sql } from "../db";
import { getSettings } from "./settings";
import { enqueueMessage } from "./enqueue";
import { transition, cancelStageBound, firstActionAt } from "./transition";
import { freshLink } from "./planner";
import { mintToken, formLink, apkLink } from "./tokens";
import { logEvent } from "./events";

/**
 * Pause = NOTHING goes out to this family. Unsent reminders/nudges are cancelled (they'd be stale);
 * transactional messages (welcome link, APK link, CRO notes) are parked as held/'paused' until Resume.
 */
export async function pauseEnrollment(id: string, actor: string): Promise<void> {
  await sql.begin(async (tx: any) => {
    const r = await tx`UPDATE enrollments SET paused = true WHERE id = ${id} AND paused = false RETURNING id`;
    if (!r.length) return; // already paused: no-op
    await logEvent(tx, id, "paused", { actor });
    await cancelStageBound(tx, id, "enrollment paused");
    // Park right away (not only at send time), so the admin sees "held: paused" immediately.
    const parked = await tx`
      UPDATE deliveries d SET status = 'held', held_reason = 'paused', updated_at = app_now()
        FROM messages m
       WHERE d.message_id = m.id AND m.enrollment_id = ${id} AND d.status IN ('queued', 'held')
      RETURNING d.id`;
    if (parked.length) await logEvent(tx, id, "held_paused", { reason: `${parked.length} unsent message(s) held until resume` });
  });
}

/**
 * Resume = the reminder clock restarts from now (no instant reminder for the days it was paused),
 * and parked messages are released. They still go through the quiet-hours check at send time.
 */
export async function resumeEnrollment(id: string, actor: string): Promise<void> {
  await sql.begin(async (tx: any) => {
    const [e] = await tx`SELECT stage FROM enrollments WHERE id = ${id} AND paused = true FOR UPDATE`;
    if (!e) return;
    const next = await firstActionAt(tx, e.stage);
    await tx`
      UPDATE enrollments SET paused = false,
             next_action_at = CASE WHEN escalation_level >= 2 THEN NULL ELSE ${next ? next.toISOString() : null}::timestamptz END
       WHERE id = ${id}`;
    const released = await tx`
      UPDATE deliveries d SET status = 'queued', held_reason = NULL, send_after = app_now(), updated_at = app_now()
        FROM messages m
       WHERE d.message_id = m.id AND m.enrollment_id = ${id} AND d.status = 'held' AND d.held_reason = 'paused'
      RETURNING d.id`;
    await logEvent(tx, id, "resumed", { actor, reason: released.length ? `${released.length} held message(s) released` : undefined });
  });
}

/**
 * Manual resend from the admin. dedupe_key = manual:{requestId}: the requestId is made once per
 * click in the UI, so a deliberate resend works but a double-click doesn't send twice.
 */
export async function manualResend(
  id: string, step: "onboarding_link" | "apk_link" | "reminder", requestId: string, actor: string,
): Promise<{ queued: boolean }> {
  return sql.begin(async (tx: any) => {
    const [e] = await tx`
      SELECT e.stage, s.id AS student_id, s.phone AS student_phone, p.id AS parent_id
        FROM enrollments e JOIN students s ON s.id = e.student_id LEFT JOIN parents p ON p.student_id = s.id
       WHERE e.id = ${id} FOR UPDATE OF e`;
    if (!e || !e.parent_id) return { queued: false };
    const s = await getSettings(tx);
    const base = { enrollmentId: id, recipientType: "parent" as const, recipientId: e.parent_id, dedupeKey: `manual:${requestId}` };
    let messageId: string | null = null;
    if (step === "onboarding_link") {
      if (e.stage !== "AWAITING_FORM") return { queued: false };
      const link = formLink(await mintToken(tx, id, "form", s.linkExpiryDays));
      ({ messageId } = await enqueueMessage(tx, { ...base, templateKey: "onboarding_link", channelKey: "onboarding_link", vars: { link } }));
    } else if (step === "apk_link") {
      if (e.stage !== "AWAITING_FIRST_LOGIN") return { queued: false };
      const link = apkLink(await mintToken(tx, id, "apk", s.linkExpiryDays));
      ({ messageId } = await enqueueMessage(tx, { ...base, templateKey: "apk_link", channelKey: "apk_link", vars: { link } }));
    } else {
      if (e.stage !== "AWAITING_FORM" && e.stage !== "AWAITING_FIRST_LOGIN") return { queued: false };
      const form = e.stage === "AWAITING_FORM";
      const link = await freshLink(tx, id, e.stage, s.linkExpiryDays);
      ({ messageId } = await enqueueMessage(tx, {
        ...base, templateKey: form ? "form_reminder" : "apk_reminder", channelKey: form ? "form_reminder" : "apk_reminder",
        vars: { link, reminderNumber: "(manual)" }, stageBound: true,
      }));
    }
    if (messageId) await logEvent(tx, id, "manual_resend", { actor, reason: step, payload: { requestId, messageId } });
    return { queued: messageId !== null };
  });
}

/** Stage 5 finished: IN_APP_ONBOARDING -> ACTIVE. Called inside Stage 5's own transaction. */
export async function markOnboarded(tx: any, enrollmentId: string): Promise<void> {
  await transition(tx, enrollmentId, "IN_APP_ONBOARDING", "ACTIVE", "student", "in-app onboarding completed");
}

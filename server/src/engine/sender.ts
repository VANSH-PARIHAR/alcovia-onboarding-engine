// The sender turns queued deliveries into provider sends, safely.
// claim (lease) -> re-check -> send with idempotency key -> record (only if we still own the lease).
import { sql } from "../db";
import { getSettings, windowOf } from "./settings";
import { inWindow, nextAllowed } from "./quietHours";
import { getContact, usable, addressFor, type Channel, type RecipientType } from "./contacts";
import { providerSend } from "./mockProvider";
import { logEvent } from "./events";
import { clock } from "./clock";

const LEASE_SECONDS = 60; // longer than any provider call; a crashed worker's claim expires after this

export type SendStats = { claimed: number; sent: number; held: number; cancelled: number; retried: number; failed: number };

/**
 * Claim due deliveries. FOR UPDATE SKIP LOCKED: two workers never claim the same row.
 * Also reclaims 'sending' rows whose lease expired (the worker crashed mid-send).
 * Deliveries held because the family is PAUSED are skipped: only resumeEnrollment releases them.
 * lease_token: a new random token per claim, so a slow "zombie" worker can't overwrite the new owner's result.
 */
export async function claimDue(limit = 50): Promise<any[]> {
  return sql`
    UPDATE deliveries SET status = 'sending', lease_until = now() + make_interval(secs => ${LEASE_SECONDS}),
           lease_token = gen_random_uuid(), attempts = attempts + 1, updated_at = app_now()
     WHERE id IN (
       SELECT id FROM deliveries
        WHERE ((status = 'queued' OR (status = 'held' AND held_reason IS DISTINCT FROM 'paused')) AND send_after <= app_now())
           OR (status = 'sending' AND lease_until < now())
        ORDER BY send_after
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED)
    RETURNING *`;
}

export async function sendDue(): Promise<SendStats> {
  const stats: SendStats = { claimed: 0, sent: 0, held: 0, cancelled: 0, retried: 0, failed: 0 };
  const claimed = await claimDue();
  stats.claimed = claimed.length;
  for (const d of claimed) {
    try {
      const r = await processDelivery(d);
      stats[r]++;
    } catch (e) {
      // Leave it 'sending': the lease expires and the next tick retries with the same idempotency key.
      console.error("[sender] delivery", d.id, e);
    }
  }
  return stats;
}

type Outcome = "sent" | "held" | "cancelled" | "retried" | "failed";

/** Process ONE claimed delivery. Exported so the crash test can drive it step by step. */
export async function processDelivery(d: any): Promise<Outcome> {
  const [ctx] = await sql`
    SELECT m.id AS message_id, m.enrollment_id, m.recipient_type, m.recipient_id, m.template_key, m.stage AS msg_stage,
           e.stage AS enr_stage, e.paused
      FROM messages m JOIN enrollments e ON e.id = m.enrollment_id
     WHERE m.id = ${d.message_id}`;
  if (!ctx) throw new Error(`delivery ${d.id} has no message`);
  // "We still own it": the row is still ours only if status and lease_token are unchanged since our claim.
  const own = (q: any) => q`id = ${d.id} AND status = 'sending' AND lease_token = ${d.lease_token}`;

  // 1) Re-check at send time: a reminder for a stage the family already left must not go out.
  if (ctx.msg_stage && (ctx.msg_stage !== ctx.enr_stage || ctx.paused)) {
    const reason = ctx.paused ? "enrollment paused" : `stage moved to ${ctx.enr_stage}`;
    await sql.begin(async (tx: any) => {
      await tx`UPDATE deliveries SET status = 'cancelled', last_error = ${reason}, lease_until = NULL, updated_at = app_now() WHERE ${own(tx)}`;
      await refreshMessageStatus(tx, ctx.message_id);
    });
    return "cancelled";
  }
  // Paused = NOTHING goes out to this family. A transactional message (welcome link, APK link) is not
  // cancelled, it is parked as held/'paused' and released by Resume, so the family still gets it later.
  if (ctx.paused) {
    await sql.begin(async (tx: any) => {
      const held = await tx`
        UPDATE deliveries SET status = 'held', held_reason = 'paused', attempts = attempts - 1,
               lease_until = NULL, updated_at = app_now()
         WHERE ${own(tx)} RETURNING id`;
      if (held.length) {
        await logEvent(tx, ctx.enrollment_id, "held_paused", {
          reason: `${ctx.template_key} via ${d.channel} held until the enrollment is resumed`, payload: { deliveryId: d.id },
        });
      }
    });
    return "held";
  }

  // 2) Quiet hours, re-checked NOW (the message may have been queued at 19:59).
  const s = await getSettings();
  const contact = await getContact(sql, ctx.recipient_type as RecipientType, ctx.recipient_id);
  const win = contact?.window ?? windowOf(s);
  const now = await clock.now();
  if (!inWindow(now, win)) {
    const at = nextAllowed(now, win);
    await sql.begin(async (tx: any) => {
      // Not a real attempt, so give the attempt back.
      const held = await tx`
        UPDATE deliveries SET status = 'held', held_reason = 'quiet_hours', send_after = ${at.toISOString()},
               attempts = attempts - 1, lease_until = NULL, updated_at = app_now()
         WHERE ${own(tx)} RETURNING id`;
      if (held.length) {
        await logEvent(tx, ctx.enrollment_id, "held_quiet_hours", {
          reason: `${ctx.template_key} via ${d.channel} held until ${at.toISOString()}`,
          payload: { deliveryId: d.id, sendAfter: at.toISOString() },
        });
      }
    });
    return "held";
  }

  // 3) Send. Idempotency key = delivery id, so a re-send after a crash is deduped by the provider.
  const res = await providerSend({ idempotencyKey: d.id, channel: d.channel, to: d.to_address ?? "", body: d.body ?? "" });

  // 4) Record, guarded by the lease token.
  return sql.begin(async (tx: any): Promise<Outcome> => {
    if (res.ok) {
      const done = await tx`
        UPDATE deliveries SET status = 'sent', sent_at = app_now(), provider_msg_id = ${res.providerMsgId},
               held_reason = NULL, lease_until = NULL, error_class = NULL, updated_at = app_now()
         WHERE ${own(tx)} RETURNING id`;
      if (!done.length) return "sent"; // lease lost: the new owner records it
      await refreshMessageStatus(tx, ctx.message_id);
      // "Count the interval from the actual send time": a reminder that waited for 08:00 pushes the next one.
      if (ctx.msg_stage && ctx.recipient_type === "parent") {
        await tx`
          UPDATE enrollments
             SET next_action_at = GREATEST(next_action_at, app_now() + make_interval(mins => ${s.reminderIntervalMinutes}))
           WHERE id = ${ctx.enrollment_id} AND stage = ${ctx.msg_stage} AND escalation_level = 0 AND next_action_at IS NOT NULL`;
      }
      return "sent";
    }
    if (res.errorClass === "transient" && d.attempts < s.retry.maxAttemptsPerChannel) {
      // Full-jitter backoff: random(0, min(cap, base * 2^(attempt-1))). Avoids synchronized retry storms.
      const ceiling = Math.min(s.retry.capSeconds, s.retry.baseSeconds * 2 ** (d.attempts - 1));
      const wait = Math.max(1, Math.round(Math.random() * ceiling));
      await tx`
        UPDATE deliveries SET status = 'queued', send_after = app_now() + make_interval(secs => ${wait}),
               error_class = 'transient', last_error = ${res.message}, lease_until = NULL, updated_at = app_now()
         WHERE ${own(tx)}`;
      await logEvent(tx, ctx.enrollment_id, "delivery_retry", {
        reason: `${d.channel}: ${res.message}; retry ${d.attempts}/${s.retry.maxAttemptsPerChannel} in ${wait}s`,
        payload: { deliveryId: d.id },
      });
      return "retried";
    }
    // Permanent error, or transient retries used up: this channel is done.
    const status = res.errorClass === "permanent" ? "failed" : "dead";
    const done = await tx`
      UPDATE deliveries SET status = ${status}, error_class = ${res.errorClass}, last_error = ${res.message},
             lease_until = NULL, updated_at = app_now()
       WHERE ${own(tx)} RETURNING id`;
    if (!done.length) return "failed";
    await failChannel(tx, ctx, d.channel, res.code, res.message);
    return "failed";
  });
}

/**
 * A channel failed for good (at send time, or later via a callback). Mark the contact so we stop
 * using a dead number/email, log it, and fall back to the next channel in the order.
 */
export async function failChannel(tx: any, ctx: any, channel: Channel, code: string, message: string) {
  if (ctx.recipient_type === "parent") {
    if (code === "invalid_number") await tx`UPDATE parents SET phone_status = 'invalid' WHERE id = ${ctx.recipient_id}`;
    if (code === "not_on_whatsapp") await tx`UPDATE parents SET phone_status = 'not_on_whatsapp' WHERE id = ${ctx.recipient_id} AND phone_status = 'ok'`;
    if (code === "bounced") await tx`UPDATE parents SET email_status = 'bounced' WHERE id = ${ctx.recipient_id}`;
  }
  await logEvent(tx, ctx.enrollment_id, "delivery_failed", {
    reason: `${ctx.template_key} via ${channel}: ${message}`, payload: { code, channel },
  });
  await fallback(tx, ctx.message_id, ctx.enrollment_id, channel);
  await refreshMessageStatus(tx, ctx.message_id);
}

/**
 * After a channel failed for good, pick the next one to try (if any):
 *  - 'single' routing: the next usable channel in the order that hasn't been tried.
 *  - 'all' routing: channels are LEGS: a phone leg (WhatsApp or SMS) and an email leg. The brief wants
 *    the link on the parent's PHONE and email, so if the phone leg fails (e.g. not on WhatsApp) we retry
 *    that leg by SMS, even when SMS isn't in the order. An email leg has no fallback (the phone leg is
 *    already in flight).
 */
async function fallback(tx: any, messageId: string, enrollmentId: string, failedChannel: Channel) {
  const [m] = await tx`SELECT * FROM messages WHERE id = ${messageId}`;
  if (!m || m.status === "cancelled") return;
  const contact = await getContact(tx, m.recipient_type, m.recipient_id);
  if (!contact) return;
  const tried = new Set((await tx`SELECT channel FROM deliveries WHERE message_id = ${messageId}`).map((r: any) => r.channel));
  const candidates: Channel[] = m.routing === "all"
    ? (failedChannel === "email" ? [] : ["sms"])
    : (m.channel_order as Channel[]);
  const next = candidates.find((ch) => !tried.has(ch) && usable(ch, contact)); // usable: an 'invalid' phone never gets SMS
  if (!next) return; // nothing left: refreshMessageStatus marks the message failed -> needs attention
  // The body was rendered per channel at enqueue; SMS may not be in the order, so reuse the WhatsApp text.
  const body = m.bodies?.[next] ?? m.bodies?.whatsapp ?? Object.values(m.bodies ?? {})[0] ?? "";
  await tx`
    INSERT INTO deliveries (message_id, channel, to_address, body)
    VALUES (${messageId}, ${next}, ${addressFor(next, contact)}, ${body})`;
  await logEvent(tx, enrollmentId, "fallback", { reason: `${m.template_key}: ${failedChannel} failed, trying ${next}`, payload: { channel: next } });
}

/**
 * A message's status is DERIVED from its deliveries (never set by hand, so it can't drift).
 * ANY delivered/sent leg makes the message delivered/sent; it is 'failed' only when every leg failed.
 */
export async function refreshMessageStatus(tx: any, messageId: string) {
  const rows = await tx`SELECT status, last_error FROM deliveries WHERE message_id = ${messageId}`;
  const st: string[] = rows.map((r: any) => r.status);
  let status: string;
  if (st.includes("delivered")) status = "delivered";
  else if (st.includes("sent")) status = "sent";
  else if (st.some((x) => ["queued", "held", "sending", "uncertain"].includes(x))) status = "pending";
  else if (st.length && st.every((x) => x === "cancelled")) status = "cancelled";
  else status = "failed";
  const reason = status === "failed" ? rows.map((r: any) => r.last_error).filter(Boolean).at(-1) ?? "all channels failed" : null;
  await tx`UPDATE messages SET status = ${status}, reason = coalesce(${reason}, reason) WHERE id = ${messageId} AND status <> 'cancelled'`;
}

/**
 * The mock provider's delayed callbacks (delivered / bounced). Async failures fall back too:
 * a bounce arrives AFTER "accepted", and we still try the next channel.
 * Forward-only: a late "delivered" never downgrades anything, and a callback for a finished delivery is ignored.
 */
export async function processCallbacks(): Promise<number> {
  return sql.begin(async (tx: any) => {
    const rows = await tx`
      SELECT * FROM provider_outbox
       WHERE callback_done = false AND callback_at <= app_now()
       ORDER BY callback_at LIMIT 100
       FOR UPDATE SKIP LOCKED`;
    for (const r of rows) {
      await tx`UPDATE provider_outbox SET callback_done = true WHERE id = ${r.id}`;
      const [d] = await tx`SELECT * FROM deliveries WHERE id = ${r.idempotency_key} FOR UPDATE`;
      if (!d || !["sending", "sent", "uncertain"].includes(d.status)) continue;
      const [ctx] = await tx`
        SELECT m.id AS message_id, m.enrollment_id, m.recipient_type, m.recipient_id, m.template_key
          FROM messages m WHERE m.id = ${d.message_id}`;
      if (r.outcome === "delivered") {
        await tx`
          UPDATE deliveries SET status = 'delivered', delivered_at = app_now(), provider_msg_id = coalesce(provider_msg_id, ${r.provider_msg_id}),
                 sent_at = coalesce(sent_at, ${r.accepted_at}), lease_until = NULL, updated_at = app_now()
           WHERE id = ${d.id}`;
        await refreshMessageStatus(tx, ctx.message_id);
      } else {
        const status = r.outcome === "bounced" ? "bounced" : "failed";
        const msg = `${d.channel} to ${d.to_address} ${status} (provider callback)`;
        await tx`
          UPDATE deliveries SET status = ${status}, error_class = 'permanent', last_error = ${msg},
                 lease_until = NULL, updated_at = app_now()
           WHERE id = ${d.id}`;
        await failChannel(tx, ctx, d.channel, status === "bounced" ? "bounced" : "failed", msg);
      }
    }
    return rows.length;
  });
}

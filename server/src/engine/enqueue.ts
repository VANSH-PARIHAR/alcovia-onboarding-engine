// The ONLY way a message gets created. Always called with the caller's transaction, so the
// message is committed together with the state change that caused it (the "outbox" pattern):
// there can never be "the stage moved but the message was never queued", or the reverse.
import { getSettings, type ChannelKey } from "./settings";
import { getContact, usable, addressFor, type Channel, type RecipientType } from "./contacts";
import { render, templateBody } from "./templates";
import { logEvent } from "./events";

export type EnqueueInput = {
  enrollmentId: string;
  recipientType: RecipientType;
  recipientId: string;
  templateKey: string;
  channelKey: ChannelKey;
  dedupeKey: string;               // deterministic, e.g. `${enr}:AWAITING_FORM:reminder:2`. UNIQUE in the DB.
  vars?: Record<string, string>;
  stageBound?: boolean;            // true for reminders: cancel unsent deliveries if the stage moves or it's paused
};

/** Standard variables every template can use, read from the enrollment. */
async function standardVars(tx: any, enrollmentId: string): Promise<Record<string, string>> {
  const [r] = await tx`
    SELECT s.name AS student_name, p.name AS parent_name, c.name AS cro_name, e.stage
      FROM enrollments e JOIN students s ON s.id = e.student_id
      LEFT JOIN parents p ON p.student_id = s.id
      LEFT JOIN staff c ON c.id = s.cro_id
     WHERE e.id = ${enrollmentId} LIMIT 1`;
  if (!r) return {};
  return {
    studentName: r.student_name ?? "", studentFirstName: String(r.student_name ?? "").split(" ")[0] ?? "",
    parentName: r.parent_name ?? "", croName: r.cro_name ?? "your CRO", stage: r.stage ?? "",
  };
}

export async function enqueueMessage(tx: any, m: EnqueueInput): Promise<{ messageId: string | null }> {
  const settings = await getSettings(tx);
  const route = settings.channels[m.channelKey];
  const contact = await getContact(tx, m.recipientType, m.recipientId);
  const order: Channel[] = (m.recipientType === "parent" && contact?.channelOrder?.length ? contact.channelOrder : route.order) as Channel[];

  // Render the body for every channel NOW, so a later fallback sends exactly this text.
  const vars = { ...(await standardVars(tx, m.enrollmentId)), ...(m.vars ?? {}) };
  const bodies: Record<string, string> = {};
  for (const ch of order) bodies[ch] = render(await templateBody(tx, m.templateKey, ch), vars);

  const [enr] = await tx`SELECT stage FROM enrollments WHERE id = ${m.enrollmentId}`;
  // ON CONFLICT DO NOTHING on dedupe_key: if the planner runs twice, the second insert is a no-op.
  const [msg] = await tx`
    INSERT INTO messages (enrollment_id, recipient_type, recipient_id, template_key, routing, channel_order, dedupe_key, stage, bodies)
    VALUES (${m.enrollmentId}, ${m.recipientType}, ${m.recipientId}, ${m.templateKey}, ${route.routing},
            ${order}, ${m.dedupeKey}, ${m.stageBound ? enr?.stage ?? null : null}, ${tx.json(bodies)})
    ON CONFLICT (dedupe_key) DO NOTHING
    RETURNING id`;
  if (!msg) return { messageId: null }; // dedupe hit: already enqueued before

  const reachable = contact ? order.filter((ch) => usable(ch, contact)) : [];
  if (reachable.length === 0) {
    // Nothing can reach this person: fail loudly (needs-attention shows failed messages).
    await tx`UPDATE messages SET status = 'failed', reason = 'no usable channel' WHERE id = ${msg.id}`;
    await logEvent(tx, m.enrollmentId, "delivery_failed", {
      reason: `${m.templateKey} to ${m.recipientType}: no usable channel`, payload: { messageId: msg.id },
    });
    return { messageId: msg.id };
  }
  // 'all' = every reachable channel at once (the welcome link must land). 'single' = first channel only;
  // the next one is created by the sender only if this one fails (a fallback chain, no spam).
  const first = route.routing === "all" ? reachable : reachable.slice(0, 1);
  for (const ch of first) {
    await tx`
      INSERT INTO deliveries (message_id, channel, to_address, body)
      VALUES (${msg.id}, ${ch}, ${addressFor(ch, contact!)}, ${bodies[ch] ?? ""})`;
  }
  return { messageId: msg.id };
}

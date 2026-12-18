// A MOCK WhatsApp / SMS / email provider. Its "server side" is the provider_outbox table,
// which is also the outbox view the brief asks for.
// It behaves like a real provider in the ways that matter:
//  - idempotency key = our delivery id, enforced by UNIQUE(idempotency_key): sending the same delivery
//    twice (e.g. after a crash) returns the SAME provider_msg_id and creates no second message;
//  - some failures happen at send time (bad number), some arrive LATER as a callback (bounced email);
//  - random transient failures (5xx) at the failureInjection rate, to exercise retries.
// Deterministic rules so the demo is repeatable: phone ...0000 = invalid number,
// phone ...1111 = not on WhatsApp (SMS still works), an email containing "bounce" bounces.
import { randomUUID } from "node:crypto";
import { sql } from "../db";
import { getSettings } from "./settings";
import type { Channel } from "./contacts";

export type SendRequest = { idempotencyKey: string; channel: Channel; to: string; body: string };
export type SendResult =
  | { ok: true; providerMsgId: string }
  | { ok: false; errorClass: "transient" | "permanent"; code: string; message: string };

// Business seconds until the provider "calls back" with delivered / bounced.
const CALLBACK_DELAY_SECONDS = 60;

export async function providerSend(req: SendRequest): Promise<SendResult> {
  const phone = req.channel !== "email";
  if (phone && req.to.endsWith("0000")) {
    return { ok: false, errorClass: "permanent", code: "invalid_number", message: `${req.to} is not a valid number` };
  }
  if (req.channel === "whatsapp" && req.to.endsWith("1111")) {
    return { ok: false, errorClass: "permanent", code: "not_on_whatsapp", message: `${req.to} is not on WhatsApp` };
  }
  const s = await getSettings();
  if (Math.random() < (s.failureInjection[req.channel] ?? 0)) {
    return { ok: false, errorClass: "transient", code: "provider_5xx", message: `${req.channel} provider returned 503 (injected)` };
  }
  const outcome = req.channel === "email" && req.to.toLowerCase().includes("bounce") ? "bounced" : "delivered";
  const providerMsgId = `${req.channel.slice(0, 2)}_${randomUUID().slice(0, 12)}`;
  // Same key twice -> DO NOTHING, then we read back the FIRST provider_msg_id.
  await sql`
    INSERT INTO provider_outbox (idempotency_key, provider_msg_id, channel, to_address, body, outcome, callback_at)
    VALUES (${req.idempotencyKey}, ${providerMsgId}, ${req.channel}, ${req.to}, ${req.body}, ${outcome},
            app_now() + make_interval(secs => ${CALLBACK_DELAY_SECONDS}))
    ON CONFLICT (idempotency_key) DO NOTHING`;
  const [row] = await sql`SELECT provider_msg_id FROM provider_outbox WHERE idempotency_key = ${req.idempotencyKey}`;
  return { ok: true, providerMsgId: row!.provider_msg_id };
}

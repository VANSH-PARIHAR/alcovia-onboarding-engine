// The BUSINESS clock. app_now() in SQL = real now() + app_clock.offset_seconds.
// WHY an offset in the DB (not a fake Date in JS): fast-forwarding then moves the REAL scheduler.
// Every query that asks "is this reminder due?" uses app_now(), so jumping the clock 4 hours makes
// the real planner fire the real reminder. There is no separate "demo mode" code path.
// Leases and the worker heartbeat use the real now(): a crash must expire in real seconds.
import { DateTime } from "luxon";
import { sql } from "../db";

async function setForwardTo(target: Date) {
  // Forward only: moving business time backwards would make "already sent" things due again.
  await sql`
    UPDATE app_clock
       SET offset_seconds = offset_seconds
         + GREATEST(0, ceil(extract(epoch FROM (${target.toISOString()}::timestamptz - app_now()))))::bigint
     WHERE id = 1`;
}

export const clock = {
  /** Business "now". Pass a tx to read it inside a transaction. */
  async now(tx: any = sql): Promise<Date> {
    const [r] = await tx`SELECT app_now() AS now`;
    return new Date(r.now);
  },

  async offsetSeconds(): Promise<number> {
    const [r] = await sql`SELECT offset_seconds FROM app_clock WHERE id = 1`;
    return Number(r?.offset_seconds ?? 0);
  },

  /** Move business time forward by N minutes. Does NOT tick: the caller ticks after. */
  async advance(minutes: number): Promise<void> {
    if (!(minutes > 0)) return;
    await sql`UPDATE app_clock SET offset_seconds = offset_seconds + ${Math.round(minutes * 60)} WHERE id = 1`;
  },

  /**
   * Jump to the next FUTURE thing the engine would do (a reminder becoming due, or a held/queued
   * delivery whose send_after arrives), then tick once so it actually happens.
   * Provider callbacks are left out on purpose: they arrive within a real minute anyway, and
   * "jump to next" should show the next business event, not a 1-minute hop.
   */
  async jumpToNext(): Promise<{ jumpedTo: string | null }> {
    const [r] = await sql`
      SELECT LEAST(
        (SELECT min(next_action_at) FROM enrollments
          WHERE paused = false AND closed_at IS NULL AND next_action_at > app_now()),
        (SELECT min(send_after) FROM deliveries WHERE send_after > app_now()
            AND (status = 'queued' OR (status = 'held' AND held_reason IS DISTINCT FROM 'paused')))
      ) AS next`;
    const { tick } = await import("./tick"); // lazy import: tick.ts imports modules that import clock
    if (!r?.next) { await tick(); return { jumpedTo: null }; }
    const target = new Date(r.next);
    await setForwardTo(target);
    await tick();
    return { jumpedTo: target.toISOString() };
  },

  /** Jump forward to the NEXT occurrence of hh:mm in IST (e.g. "21:30" to show quiet hours). Does NOT tick. */
  async jumpToIst(hhmm: string): Promise<void> {
    const [h, m] = hhmm.split(":").map(Number);
    if (h === undefined || m === undefined || Number.isNaN(h) || Number.isNaN(m)) throw new Error("time must be HH:MM");
    const now = DateTime.fromJSDate(await clock.now()).setZone("Asia/Kolkata");
    let target = now.set({ hour: h, minute: m, second: 0, millisecond: 0 });
    if (target <= now) target = target.plus({ days: 1 });
    await setForwardTo(target.toJSDate());
  },
};

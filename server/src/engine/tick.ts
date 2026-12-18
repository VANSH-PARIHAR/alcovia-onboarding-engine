// One tick = one pass of the whole engine. Order matters:
//  1) provider callbacks first (a bounce may create a fallback delivery we can send next),
//  2) sender: send what is ALREADY due (e.g. a reminder held overnight). Sending it pushes that
//     enrollment's next_action_at forward, so step 3 won't also plan the NEXT reminder in the same tick
//     (after a big clock jump that would put two reminders on the parent's phone at once),
//  3) planner (due reminders / escalations become queued deliveries),
//  4) sender again (send what step 3 just queued, so a reminder goes out in the tick that planned it),
//  5) hooks (Stage 6's daily study-log rule).
// Ticks never overlap: a second tick() waits for the running one, then runs.
import { sql } from "../db";
import { clock } from "./clock";
import { planDue } from "./planner";
import { sendDue, processCallbacks, type SendStats } from "./sender";

export type TickStats = {
  at: string; callbacks: number;
  planned: { reminders: number; escalations: number; nudges: number };
  sent: SendStats; hookErrors: number; ms: number;
};

const hooks: Array<(now: Date) => Promise<void>> = [];
/** Stage 6 registers its rule here. Works before startWorker() (it's just an array). */
export function registerTickHook(fn: (now: Date) => Promise<void>): void {
  hooks.push(fn);
}

let chain: Promise<unknown> = Promise.resolve();
let running = false;
export const isTicking = () => running;

export function tick(): Promise<TickStats> {
  const p = chain.then(runTick, runTick); // run after the previous tick, even if it failed
  chain = p.catch(() => {});
  return p;
}

async function runTick(): Promise<TickStats> {
  running = true;
  const t0 = performance.now();
  try {
    const callbacks = await processCallbacks();
    const early = await sendDue();
    const planned = await planDue();
    const late = await sendDue();
    const sent = Object.fromEntries(
      Object.keys(late).map((k) => [k, early[k as keyof SendStats] + late[k as keyof SendStats]]),
    ) as SendStats;
    let hookErrors = 0;
    const now = await clock.now();
    for (const h of hooks) {
      try { await h(now); } catch (e) { hookErrors++; console.error("[tick] hook failed", e); }
    }
    const stats: TickStats = { at: now.toISOString(), callbacks, planned, sent, hookErrors, ms: Math.round(performance.now() - t0) };
    // Heartbeat uses the REAL now(): "is the worker alive" is about real seconds, not business time.
    await sql`UPDATE worker_heartbeat SET last_tick_at = now(), last_stats = ${sql.json(stats as any)} WHERE id = 1`;
    return stats;
  } finally {
    running = false;
  }
}

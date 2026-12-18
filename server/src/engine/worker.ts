// The in-process worker: one tick every 2 real seconds. If a tick is still running, we skip
// (never pile up). The same tick() is exposed as POST /api/internal/tick for tests and demos.
import { tick, isTicking } from "./tick";

const EVERY_MS = 2000;
let timer: ReturnType<typeof setInterval> | null = null;

export function startWorker() {
  if (timer) return;
  timer = setInterval(() => {
    if (isTicking()) return;
    tick().catch((e) => console.error("[worker] tick failed", e));
  }, EVERY_MS);
  console.log(`[worker] ticking every ${EVERY_MS / 1000}s`);
}

export function stopWorker() {
  if (timer) clearInterval(timer);
  timer = null;
}

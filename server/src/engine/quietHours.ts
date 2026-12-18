// Quiet hours are PURE functions: (a date, a window) -> a date. No DB, no "now".
// WHY pure: the trickiest bug class here is time zones, and pure functions are easy to
// test under any machine TZ (the tests run under UTC and America/New_York).
// The window is HALF-OPEN [start, end): 08:00 is allowed, 20:00 is not.
import { DateTime } from "luxon";

export type Window = { tz: string; start: string; end: string }; // "08:00", "20:00"

function hm(s: string): { hour: number; minute: number } {
  const [h, m] = s.split(":").map(Number);
  return { hour: h ?? 0, minute: m ?? 0 };
}

/** Is `date` inside the allowed sending window? */
export function inWindow(date: Date, w: Window): boolean {
  const t = DateTime.fromJSDate(date).setZone(w.tz);
  const mins = t.hour * 60 + t.minute;
  const s = hm(w.start), e = hm(w.end);
  const start = s.hour * 60 + s.minute, end = e.hour * 60 + e.minute;
  // Normal window (08:00-20:00). We also allow a window that wraps midnight (22:00-06:00).
  return start <= end ? mins >= start && mins < end : mins >= start || mins < end;
}

/** The earliest moment >= date when we may send. If we're already inside the window, that's `date` itself. */
export function nextAllowed(date: Date, w: Window): Date {
  if (inWindow(date, w)) return date;
  const t = DateTime.fromJSDate(date).setZone(w.tz);
  // Window start TODAY in the window's zone (Luxon handles the offset, not the machine TZ).
  const startToday = t.set({ ...hm(w.start), second: 0, millisecond: 0 });
  // Before today's start -> today's start. After the end -> tomorrow's start.
  return (startToday > t ? startToday : startToday.plus({ days: 1 })).toJSDate();
}

/** When the window next opens or closes (for the admin clock banner). */
export function nextWindowChange(date: Date, w: Window): Date {
  const t = DateTime.fromJSDate(date).setZone(w.tz);
  const edge = inWindow(date, w) ? w.end : w.start;
  const today = t.set({ ...hm(edge), second: 0, millisecond: 0 });
  return (today > t ? today : today.plus({ days: 1 })).toJSDate();
}

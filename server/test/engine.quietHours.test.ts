// Pure quiet-hours tests. Run under different machine time zones to prove we never use the machine TZ:
//   TZ=UTC bun test test/engine.quietHours.test.ts
//   TZ=America/New_York bun test test/engine.quietHours.test.ts
import { test, expect } from "bun:test";
import { DateTime } from "luxon";
import { nextAllowed, inWindow, nextWindowChange } from "../src/engine/quietHours";

const W = { tz: "Asia/Kolkata", start: "08:00", end: "20:00" };
const ist = (s: string) => DateTime.fromISO(s, { zone: "Asia/Kolkata" }).toJSDate();
const asIst = (d: Date) => DateTime.fromJSDate(d).setZone("Asia/Kolkata").toFormat("yyyy-MM-dd HH:mm");

test("brief example: due 22:00 IST -> 08:00 IST next day", () => {
  expect(asIst(nextAllowed(ist("2026-12-18T22:00"), W))).toBe("2026-12-19 08:00");
});
test("inside the window: unchanged", () => {
  const d = ist("2026-12-18T14:30");
  expect(nextAllowed(d, W).getTime()).toBe(d.getTime());
});
test("half-open: 08:00 allowed, 20:00 not, 19:59 allowed", () => {
  expect(inWindow(ist("2026-12-18T08:00"), W)).toBe(true);
  expect(inWindow(ist("2026-12-18T19:59"), W)).toBe(true);
  expect(inWindow(ist("2026-12-18T20:00"), W)).toBe(false);
  expect(asIst(nextAllowed(ist("2026-12-18T20:00"), W))).toBe("2026-12-19 08:00");
});
test("early morning: 03:00 -> 08:00 the SAME day", () => {
  expect(asIst(nextAllowed(ist("2026-12-18T03:00"), W))).toBe("2026-12-18 08:00");
});
test("just after midnight IST (still the previous day in UTC) -> 08:00 IST that day", () => {
  // 00:30 IST = 19:00 UTC the day before: a machine-TZ bug would pick the wrong date.
  expect(asIst(nextAllowed(ist("2026-12-19T00:30"), W))).toBe("2026-12-19 08:00");
});
test("month/year rollover: 31 Dec 23:00 -> 1 Jan 08:00", () => {
  expect(asIst(nextAllowed(ist("2026-12-31T23:00"), W))).toBe("2027-01-01 08:00");
});
test("next window change", () => {
  expect(asIst(nextWindowChange(ist("2026-12-18T10:00"), W))).toBe("2026-12-18 20:00");
  expect(asIst(nextWindowChange(ist("2026-12-18T21:00"), W))).toBe("2026-12-19 08:00");
});

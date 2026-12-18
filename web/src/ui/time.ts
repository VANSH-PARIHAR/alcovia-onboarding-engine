// Every time on screen is IST. The API sends UTC ISO strings.
const TZ = "Asia/Kolkata";

const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, ...opts });
const fTime = fmt({ hour: "2-digit", minute: "2-digit", hour12: false });
const fTimeS = fmt({ hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
const fDay = fmt({ weekday: "short", day: "numeric", month: "short" });
const fKey = fmt({ year: "numeric", month: "2-digit", day: "2-digit" });

const d = (v: string | Date) => (typeof v === "string" ? new Date(v) : v);

/** "21:30" */
export const istTime = (v: string | Date | null | undefined) => (v ? fTime.format(d(v)) : "—");
/** "21:30:05" */
export const istTimeS = (v: string | Date) => fTimeS.format(d(v));
/** "Fri 18 Dec" */
export const istDay = (v: string | Date) => fDay.format(d(v)).replace(",", "");
/** "Fri 18 Dec, 21:30" */
export const istDateTime = (v: string | Date | null | undefined) => (v ? `${istDay(v)}, ${istTime(v)}` : "—");
/** stable per-IST-day key, for grouping */
export const istDayKey = (v: string | Date) => fKey.format(d(v));

/** minutes since IST midnight, 0..1440 */
export function istMinutes(v: string | Date): number {
  const [h, m] = fTime.format(d(v)).split(":").map(Number);
  return (h % 24) * 60 + m;
}

/** Relative to a reference "now" (the business clock), e.g. "08:00 tomorrow" or "21:30 today". */
export function istRelative(v: string | Date | null | undefined, now: string | Date): string {
  if (!v) return "—";
  const a = istDayKey(v), b = istDayKey(now);
  if (a === b) return `${istTime(v)} today`;
  const tomorrow = istDayKey(new Date(d(now).getTime() + 86400000));
  if (a === tomorrow) return `${istTime(v)} tomorrow`;
  const yesterday = istDayKey(new Date(d(now).getTime() - 86400000));
  if (a === yesterday) return `${istTime(v)} yesterday`;
  return istDateTime(v);
}

/** 3h 05m / 2d 4h / 12m */
export function duration(seconds: number | null | undefined): string {
  if (seconds == null || !isFinite(seconds)) return "—";
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60), h = Math.floor(m / 60), dd = Math.floor(h / 24);
  if (dd > 0) return `${dd}d ${h % 24}h`;
  if (h > 0) return `${h}h ${String(m % 60).padStart(2, "0")}m`;
  if (m > 0) return `${m}m`;
  return `${s}s`;
}

/** "+3h 05m" from an offset in seconds */
export const offsetLabel = (sec: number) => (sec >= 0 ? "+" : "−") + duration(Math.abs(sec));

const hhmm = (s: string) => { const [h, m] = s.split(":").map(Number); return h * 60 + (m || 0); };

/** When something due at `v` will actually reach a family, given the sending window (IST, e.g. "08:00"–"20:00"). */
export function effectiveSendTime(v: string, windowStart = "08:00", windowEnd = "20:00"): { at: string; held: boolean } {
  const t = Date.parse(v);
  const exact = (t / 60000 + 330) % 1440; // IST minute of day, fractional
  const min = ((exact % 1440) + 1440) % 1440;
  const s = hhmm(windowStart), e = hhmm(windowEnd);
  if (min >= s && min < e) return { at: v, held: false };
  const delta = min < s ? s - min : 1440 - min + s;
  return { at: new Date(t + delta * 60000).toISOString(), held: true };
}

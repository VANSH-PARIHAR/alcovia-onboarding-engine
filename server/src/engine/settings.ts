// Settings live in ONE jsonb row (settings.id = 1), validated by Zod.
// WHY one row of JSON: ops can change intervals, channels and quiet hours from the admin
// panel without a deploy, and the same schema validates both reads (here) and writes (PUT /settings).
import { z } from "zod";
import { sql } from "../db";

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "use HH:MM (24h)");
const channel = z.enum(["whatsapp", "sms", "email"]);
const route = z.object({ routing: z.enum(["all", "single"]), order: z.array(channel).min(1) });

// z.object STRIPS unknown keys (Zod's default), so an old row that still has a removed key
// (e.g. escalation.croCallTaskAfterReminders) still parses instead of falling back to defaults.
export const SettingsSchema = z.object({
  timezone: z.string().default("Asia/Kolkata"),
  quietStart: hhmm.default("08:00"), // allowed window START (sending allowed from here)
  quietEnd: hhmm.default("20:00"),   // allowed window END (no sending from here)
  reminderIntervalMinutes: z.number().int().min(1).default(240),
  maxReminders: z.number().int().min(0).max(20).default(3),
  // The CRO call task fires right after the last reminder (maxReminders): one knob, not two that can disagree.
  escalation: z.object({
    dailyParentNudges: z.number().int().min(0).default(3),
  }).default({ dailyParentNudges: 3 }),
  linkExpiryDays: z.number().int().min(1).default(7),
  stuckAfterHours: z.number().int().min(1).default(24),
  channels: z.object({
    onboarding_link: route.default({ routing: "all", order: ["whatsapp", "email"] }),
    form_reminder: route.default({ routing: "single", order: ["whatsapp", "sms", "email"] }),
    apk_link: route.default({ routing: "all", order: ["whatsapp", "sms"] }),
    apk_reminder: route.default({ routing: "single", order: ["whatsapp", "sms", "email"] }),
    cro: route.default({ routing: "single", order: ["email"] }),
    study_log_nudge: route.default({ routing: "single", order: ["whatsapp", "sms"] }),
  }).default({
    onboarding_link: { routing: "all", order: ["whatsapp", "email"] },
    form_reminder: { routing: "single", order: ["whatsapp", "sms", "email"] },
    apk_link: { routing: "all", order: ["whatsapp", "sms"] },
    apk_reminder: { routing: "single", order: ["whatsapp", "sms", "email"] },
    cro: { routing: "single", order: ["email"] },
    study_log_nudge: { routing: "single", order: ["whatsapp", "sms"] },
  }),
  retry: z.object({
    maxAttemptsPerChannel: z.number().int().min(1).default(3),
    baseSeconds: z.number().min(1).default(30),
    capSeconds: z.number().min(1).default(900),
  }).default({ maxAttemptsPerChannel: 3, baseSeconds: 30, capSeconds: 900 }),
  failureInjection: z.object({
    whatsapp: z.number().min(0).max(1).default(0),
    sms: z.number().min(0).max(1).default(0),
    email: z.number().min(0).max(1).default(0),
  }).default({ whatsapp: 0, sms: 0, email: 0 }),
  stage6: z.object({
    enabled: z.boolean().default(true),
    studyLogDueBy: hhmm.default("19:00"),
    parentAfterMissedDays: z.number().int().min(1).default(2),
    croAfterMissedDays: z.number().int().min(1).default(3),
  }).default({ enabled: true, studyLogDueBy: "19:00", parentAfterMissedDays: 2, croAfterMissedDays: 3 }),
});

export type Settings = z.infer<typeof SettingsSchema>;
export type ChannelKey = keyof Settings["channels"];
export const DEFAULT_SETTINGS: Settings = SettingsSchema.parse({});

/** Reads settings. Missing row or a bad row -> defaults, so the engine never stops because of config. */
export async function getSettings(tx: any = sql): Promise<Settings> {
  const [row] = await tx`SELECT data FROM settings WHERE id = 1`;
  if (!row) return DEFAULT_SETTINGS;
  const parsed = SettingsSchema.safeParse(row.data);
  if (!parsed.success) {
    console.error("[engine] settings row invalid, using defaults", parsed.error.issues);
    return DEFAULT_SETTINGS;
  }
  return parsed.data;
}

/** The sending window from settings (a parent's own override wins, see sender.ts). */
export function windowOf(s: Settings) {
  return { tz: s.timezone, start: s.quietStart, end: s.quietEnd };
}

// The engine's public API. Other modules import ONLY from here.
export { clock } from "./clock";
export { getSettings, SettingsSchema, DEFAULT_SETTINGS, windowOf, type Settings, type ChannelKey } from "./settings";
export { startEnrollment, type StartEnrollmentInput } from "./enroll";
export { transition, type Stage } from "./transition";
export { enqueueMessage, type EnqueueInput } from "./enqueue";
export { tick, registerTickHook, type TickStats } from "./tick";
export { pauseEnrollment, resumeEnrollment, manualResend, markOnboarded } from "./actions";
export { startWorker, stopWorker } from "./worker";
export { hashToken, newToken, mintToken, findToken, formLink, apkLink } from "./tokens";
export { inWindow, nextAllowed, nextWindowChange } from "./quietHours";

import { inWindow } from "./quietHours";
import { windowOf, type Settings } from "./settings";
/** Is business time `date` inside quiet hours (sending NOT allowed)? */
export const inQuietHours = (date: Date, s: Settings) => !inWindow(date, windowOf(s));

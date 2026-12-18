// Template rendering: {{var}} placeholders. Template text comes from the `templates` table
// (seeded, editable in admin). If a template is missing we use a built-in fallback,
// so a missing row never blocks a message (and the engine works before seeding).

export const FALLBACK_TEMPLATES: Record<string, string> = {
  onboarding_link: "Hi {{parentName}}, welcome to Alcovia! Please fill {{studentFirstName}}'s onboarding form: {{link}}",
  form_reminder: "Reminder {{reminderNumber}}: {{parentName}}, {{studentFirstName}}'s onboarding form is still pending: {{link}}",
  cro_new_student: "New student {{studentName}} assigned to you, {{croName}}. Parent: {{parentName}}.",
  cro_form_reminder: "{{croName}}: {{studentName}}'s parent hasn't filled the form yet (reminder {{reminderNumber}} sent).",
  apk_link: "Thanks {{parentName}}! Install the Alcovia app for {{studentFirstName}} and sign in: {{link}}",
  apk_reminder: "Reminder {{reminderNumber}}: {{studentFirstName}} hasn't signed in to the Alcovia app yet: {{link}}",
  cro_apk_reminder: "{{croName}}: {{studentName}} hasn't logged in to the app yet (reminder {{reminderNumber}} sent).",
  cro_escalation: "CALL TASK for {{croName}}: {{studentName}} is stuck at {{stage}} after all reminders. Please call {{parentName}}.",
  parent_daily_nudge: "Hi {{parentName}}, a gentle nudge: {{studentFirstName}}'s Alcovia onboarding is waiting for you: {{link}}",
  study_log_nudge_student: "Hi {{studentFirstName}}, don't forget today's study log in the Alcovia app!",
  study_log_nudge_parent: "Hi {{parentName}}, {{studentFirstName}} has missed {{daysMissed}} days of study logs.",
  cro_inactivity: "{{croName}}: {{studentName}} has missed {{daysMissed}} days of study logs. Please check in.",
};

export function render(body: string, vars: Record<string, string>): string {
  // Unknown variables render as "" (never a raw "{{x}}" in a parent's WhatsApp).
  return body.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => vars[k] ?? "");
}

/** Template body for (key, channel): the exact channel row, else any row for the key, else the fallback. */
export async function templateBody(tx: any, key: string, channel: string): Promise<string> {
  const rows = await tx`SELECT channel, body FROM templates WHERE key = ${key}`;
  const exact = rows.find((r: any) => r.channel === channel);
  const any = exact ?? rows.find((r: any) => r.channel === "default") ?? rows[0];
  return any?.body ?? FALLBACK_TEMPLATES[key] ?? `{{studentName}}: ${key}`;
}

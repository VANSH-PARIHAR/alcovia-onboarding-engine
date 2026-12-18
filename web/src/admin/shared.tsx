import { createContext, useContext, type ReactNode } from "react";
import { motion } from "framer-motion";
import type { ClockInfo, Overview } from "../lib/adminApi";
import { istDateTime, stageLabel } from "../ui";

export type AdminCtx = {
  overview: Overview | null;
  overviewError: string | null;
  clock: ClockInfo | null;
  /** business "now" as ISO, for relative labels */
  now: string;
  setClock: (c: ClockInfo) => void;
  openTrial: () => void;
  openPayment: () => void;
};
export const Ctx = createContext<AdminCtx>(null as unknown as AdminCtx);
export const useAdmin = () => useContext(Ctx);

export function Page({ title, sub, actions, children }: { title: string; sub?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
      className="mx-auto w-full max-w-[1280px] px-6 py-6 lg:px-8"
    >
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-[28px] font-semibold leading-tight">{title}</h1>
          {sub && <div className="mt-1 text-[13.5px] text-ink-2 max-w-[80ch]">{sub}</div>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </header>
      {children}
    </motion.div>
  );
}

export const TEMPLATE_LABEL: Record<string, string> = {
  onboarding_link: "Onboarding link",
  form_reminder: "Form reminder",
  cro_new_student: "CRO: new student",
  cro_form_reminder: "CRO: form overdue",
  apk_link: "App download link",
  apk_reminder: "App login reminder",
  cro_apk_reminder: "CRO: app login overdue",
  cro_escalation: "CRO: call the family",
  parent_daily_nudge: "Daily parent nudge",
  study_log_nudge_student: "Study log nudge (student)",
  study_log_nudge_parent: "Study log nudge (parent)",
  cro_inactivity: "CRO: student inactive",
};
export const templateLabel = (k: string) => TEMPLATE_LABEL[k] ?? k.replace(/_/g, " ");

export const RECIPIENT_LABEL: Record<string, string> = { parent: "Parent", student: "Student", cro: "CRO" };

/** Server text (event reasons, attention details) can carry ISO times, stage enums and template keys: make it read in IST and words. */
export const tidy = (t: string) =>
  t
    .replace(/\d{4}-\d{2}-\d{2}T[\d:.]+(?:Z|[+-]\d{2}:\d{2})/g, (m) => `${istDateTime(m)} IST`)
    .replace(/\b(AWAITING_FORM|AWAITING_FIRST_LOGIN|IN_APP_ONBOARDING|ACTIVE)\b/g, (m) => stageLabel(m))
    .replace(/\b[a-z]+(?:_[a-z]+)+\b/g, (m) => (TEMPLATE_LABEL[m] ? TEMPLATE_LABEL[m].toLowerCase() : m.replace(/_/g, " ")))
    .replace(/\bvia (whatsapp|sms|email)\b/gi, (_, c: string) => `via ${c.toLowerCase() === "whatsapp" ? "WhatsApp" : c.toLowerCase() === "sms" ? "SMS" : "email"}`);

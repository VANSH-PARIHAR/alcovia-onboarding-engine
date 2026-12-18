import clsx from "clsx";
import {
  Ban, Check, CheckCheck, Circle, CircleQuestionMark, CircleSlash, LoaderCircle, Mail, MessageCircle,
  Pause, Smartphone, Undo2, X, type LucideIcon,
} from "lucide-react";

/** One status vocabulary for every screen: same glyph, colour and word. Never colour alone. */
export type DeliveryStatus =
  | "queued" | "held" | "sending" | "sent" | "delivered" | "failed" | "bounced" | "dead" | "cancelled" | "uncertain";

type Meta = { label: string; icon: LucideIcon; cls: string; spin?: boolean; why: string };

export const STATUS: Record<DeliveryStatus, Meta> = {
  queued:    { label: "Queued",    icon: Circle,             cls: "bg-quiet-bg text-quiet border-quiet/20", why: "Waiting for the worker to pick it up" },
  held:      { label: "Held",      icon: Pause,              cls: "bg-held-bg text-held border-marigold/50", why: "Held for quiet hours, sends at 08:00 IST" },
  sending:   { label: "Sending",   icon: LoaderCircle,       cls: "bg-surface text-info border-info/60", spin: true, why: "Handed to the provider, waiting for an answer" },
  sent:      { label: "Sent",      icon: Check,              cls: "bg-info-bg text-info border-info/25", why: "Accepted by the provider" },
  delivered: { label: "Delivered", icon: CheckCheck,         cls: "bg-ok-bg text-ok border-ok/25", why: "The provider confirmed delivery" },
  failed:    { label: "Failed",    icon: X,                  cls: "bg-signal-bg text-signal border-signal/30", why: "The provider refused it; it will retry or fall back" },
  bounced:   { label: "Bounced",   icon: Undo2,              cls: "bg-surface text-signal border-signal/60", why: "Accepted, then returned by the mail server" },
  dead:      { label: "Gave up",   icon: Ban,                cls: "bg-signal text-white border-signal", why: "Every attempt and channel failed: a person must act" },
  cancelled: { label: "Cancelled", icon: CircleSlash,        cls: "bg-transparent text-quiet border-quiet/40 border-dashed line-through decoration-quiet/50", why: "No longer needed (the family moved on, or it was paused)" },
  uncertain: { label: "Uncertain", icon: CircleQuestionMark, cls: "bg-uncertain-bg text-uncertain border-uncertain/30", why: "Crashed mid-send: we don't know if it went. Not resent automatically" },
};

export function statusMeta(s: string): Meta {
  return (STATUS as Record<string, Meta>)[s] ?? { label: s, icon: Circle, cls: "bg-quiet-bg text-quiet border-quiet/20", why: s };
}

/** Held carries its reason: quiet hours (releases at 08:00) or paused (releases on resume). */
export const heldLabel = (heldReason?: string | null) => (heldReason === "paused" ? "Held · enrollment paused" : heldReason === "quiet_hours" ? "Held · quiet hours → 08:00" : "Held");

export function StatusChip({ status, size = "md", className, title, label, heldReason }: { status: string; size?: "sm" | "md"; className?: string; title?: string; label?: string; heldReason?: string | null }) {
  const m = statusMeta(status);
  const Icon = m.icon;
  return (
    <span
      title={title ?? (status === "held" && heldReason === "paused" ? "Held while automation is paused; sends when you resume" : m.why)}
      className={clsx(
        "inline-flex items-center gap-1 rounded-full border font-medium whitespace-nowrap leading-none",
        size === "sm" ? "px-1.5 py-[3px] text-[11.5px]" : "px-2 py-1 text-[12.5px]",
        m.cls, className,
      )}
    >
      <Icon aria-hidden size={size === "sm" ? 11 : 13} strokeWidth={2.4} className={clsx(m.spin && "spin", "no-underline")} />
      <span>{label ?? (status === "held" && heldReason ? heldLabel(heldReason) : m.label)}</span>
    </span>
  );
}

/* ---------- channels ---------- */
export type Channel = "whatsapp" | "sms" | "email";
export const CHANNEL: Record<Channel, { label: string; icon: LucideIcon }> = {
  whatsapp: { label: "WhatsApp", icon: MessageCircle },
  sms: { label: "SMS", icon: Smartphone },
  email: { label: "Email", icon: Mail },
};
export function ChannelTag({ channel, className }: { channel: string; className?: string }) {
  const c = (CHANNEL as Record<string, { label: string; icon: LucideIcon }>)[channel] ?? { label: channel, icon: Circle };
  const Icon = c.icon;
  return (
    <span className={clsx("inline-flex items-center gap-1 text-[12.5px] text-ink-2 whitespace-nowrap", className)}>
      <Icon aria-hidden size={13} /> {c.label}
    </span>
  );
}

/* ---------- stages ---------- */
export const STAGES = ["AWAITING_FORM", "AWAITING_FIRST_LOGIN", "IN_APP_ONBOARDING", "ACTIVE"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABEL: Record<Stage, string> = {
  AWAITING_FORM: "Awaiting form",
  AWAITING_FIRST_LOGIN: "Awaiting app login",
  IN_APP_ONBOARDING: "In-app onboarding",
  ACTIVE: "Active",
};
export const stageLabel = (s: string) => (STAGE_LABEL as Record<string, string>)[s] ?? s;

/** Four pips; the current one filled. */
export function StageSteps({ stage, className }: { stage: string; className?: string }) {
  const i = STAGES.indexOf(stage as Stage);
  return (
    <span className={clsx("inline-flex items-center gap-1", className)} aria-label={`Stage ${i + 1} of 4: ${stageLabel(stage)}`}>
      {STAGES.map((s, j) => (
        <span key={s} className={clsx("h-1.5 rounded-full transition-all", j < i ? "w-4 bg-ink" : j === i ? "w-6 bg-ink" : "w-4 bg-line")} />
      ))}
    </span>
  );
}

/** Small neutral tag for facts that are not delivery status (Paused, Escalated L2, Trial). */
export function Tag({ children, tone = "quiet", className }: { children: React.ReactNode; tone?: "quiet" | "signal" | "held" | "night" | "ok"; className?: string }) {
  const tones = {
    quiet: "bg-quiet-bg text-quiet",
    signal: "bg-signal-bg text-signal",
    held: "bg-held-bg text-held",
    night: "bg-night text-night-text",
    ok: "bg-ok-bg text-ok",
  };
  return <span className={clsx("inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11.5px] font-semibold", tones[tone], className)}>{children}</span>;
}

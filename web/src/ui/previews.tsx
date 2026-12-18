import clsx from "clsx";
import { CheckCheck, Check } from "lucide-react";
import type { ReactNode } from "react";

/** Turns bare URLs into underlined text so previews read like the real thing. */
function linkify(text: string) {
  const parts = text.split(/(https?:\/\/\S+|\/form\/\S+|\/student\S*)/g);
  return parts.map((p, i) =>
    i % 2 ? (
      <span key={i} className="underline decoration-1 underline-offset-2 text-[#027eb5] break-all">{p}</span>
    ) : (
      <span key={i}>{p}</span>
    ),
  );
}

/** A WhatsApp message as the parent would see it. */
export function WhatsAppBubble({ body, time, ticks = "sent", from = "Alcovia", className }: { body: string; time?: string; ticks?: "none" | "sent" | "delivered"; from?: string; className?: string }) {
  return (
    <div className={clsx("relative max-w-[340px] rounded-[10px] rounded-tl-[2px] bg-wa px-2.5 pt-1.5 pb-1 text-[13.5px] text-[#111b21] shadow-[0_1px_0.5px_rgba(11,20,26,.13)]", className)}>
      <div className="text-[12px] font-semibold text-[#1f8a70] mb-0.5">{from}</div>
      <div className="whitespace-pre-wrap break-words leading-snug">{linkify(body)}</div>
      <div className="flex items-center justify-end gap-1 text-[11px] text-[#667781] mt-0.5 tnum">
        {time}
        {ticks === "delivered" && <CheckCheck size={14} className="text-[#53bdeb]" aria-label="Delivered" />}
        {ticks === "sent" && <Check size={14} aria-label="Sent" />}
      </div>
    </div>
  );
}

/** An SMS as it lands in Messages. */
export function SmsBubble({ body, time, sender = "AX-ALCOVA", className }: { body: string; time?: string; sender?: string; className?: string }) {
  return (
    <div className={clsx("max-w-[320px]", className)}>
      <div className="text-[11px] text-ink-3 mb-1 pl-1">{sender}{time && <span className="tnum"> · {time}</span>}</div>
      <div className="rounded-[18px] rounded-bl-[5px] bg-sms px-3 py-2 text-[13.5px] leading-snug text-[#111] whitespace-pre-wrap break-words">
        {linkify(body)}
      </div>
    </div>
  );
}

/** An email, inbox-card style. First line of body is the subject when no subject is given. */
export function EmailCard({ body, subject, to, time, className }: { body: string; subject?: string; to?: string; time?: string; className?: string }) {
  let subj = subject;
  let text = body;
  if (!subj) {
    const m = body.match(/^Subject:\s*(.+)\n+/i);
    if (m) { subj = m[1]; text = body.slice(m[0].length); }
  }
  return (
    <div className={clsx("max-w-[420px] rounded-lg border border-line bg-surface text-[13px]", className)}>
      <div className="flex items-start gap-2.5 border-b border-line-2 px-3 py-2.5">
        <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-night text-[13px] font-semibold text-marigold-soft font-display">A</div>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-semibold truncate">Alcovia Onboarding</span>
            {time && <span className="text-[11.5px] text-ink-3 tnum shrink-0">{time}</span>}
          </div>
          {to && <div className="text-[11.5px] text-ink-3 truncate">to {to}</div>}
        </div>
      </div>
      <div className="px-3 py-2.5">
        <div className="font-semibold mb-1">{subj ?? "A message from Alcovia"}</div>
        <div className="whitespace-pre-wrap break-words text-ink-2 leading-relaxed">{linkify(text)}</div>
      </div>
    </div>
  );
}

/** Picks the right preview for a channel. */
export function MessagePreview({ channel, body, time, to, delivered }: { channel: string; body: string; time?: string; to?: string; delivered?: boolean }) {
  if (channel === "whatsapp") return <WhatsAppBubble body={body} time={time} ticks={delivered ? "delivered" : "sent"} />;
  if (channel === "sms") return <SmsBubble body={body} time={time} />;
  return <EmailCard body={body} to={to} time={time} />;
}

/** A 390px phone frame (the only large radius in the system). */
export function PhoneFrame({ children, className, dark }: { children: ReactNode; className?: string; dark?: boolean }) {
  return (
    <div className={clsx("relative mx-auto w-[390px] max-w-full rounded-[var(--radius-phone)] border-[10px] border-ink bg-ink shadow-[0_30px_60px_-20px_rgba(26,32,48,.45)]", className)}>
      <div className="absolute left-1/2 top-1.5 z-10 h-[22px] w-[110px] -translate-x-1/2 rounded-full bg-ink" />
      <div className={clsx("relative h-[760px] max-h-[82vh] overflow-y-auto rounded-[24px]", dark ? "bg-night text-white" : "bg-surface")}>{children}</div>
    </div>
  );
}

/** WhatsApp chat wallpaper container, for stacking bubbles. */
export function WaWall({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={clsx("rounded-lg bg-wa-wall p-3 space-y-2", className)}>{children}</div>;
}

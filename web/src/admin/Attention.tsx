import clsx from "clsx";
import { motion } from "framer-motion";
import { Ban, CircleQuestionMark, Clock, Cpu, MailX, PhoneOff, ShieldAlert, Siren, X, CheckCheck, type LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { api, usePoll, type AttentionKind } from "../lib/adminApi";
import { Empty, ErrorNote, Skeleton, istRelative } from "../ui";
import { Page, tidy, useAdmin } from "./shared";
import { FixContactModal } from "./Modals";
import { useState } from "react";

const KIND: Record<AttentionKind, { label: string; icon: LucideIcon; fix: string }> = {
  worker_down: { label: "Worker stopped", icon: Cpu, fix: "Nothing is being sent. Restart the server; queued messages resume safely." },
  uncertain_send: { label: "Unsure if sent", icon: CircleQuestionMark, fix: "The worker stopped mid-send. Check with the family before resending." },
  invalid_number: { label: "Wrong phone number", icon: PhoneOff, fix: "Call or email the parent for a correct number, then resend the step." },
  bounced_email: { label: "Email bounced", icon: MailX, fix: "Confirm the parent's email address, then resend the step." },
  failed_send: { label: "Failed after every retry", icon: Ban, fix: "Every channel gave up. Contact the family directly." },
  escalated: { label: "Escalated to the CRO", icon: Siren, fix: "Reminders ran out. The CRO should call the family." },
  stuck: { label: "Stuck too long", icon: Clock, fix: "Past the time limit for this stage. Look at the timeline for why." },
  bad_webhook: { label: "Rejected webhook", icon: ShieldAlert, fix: "A payment webhook had a bad signature. Check the Razorpay secret." },
};
const ORDER: AttentionKind[] = ["worker_down", "uncertain_send", "invalid_number", "bounced_email", "failed_send", "escalated", "stuck", "bad_webhook"];

export default function Attention() {
  const { data, error, refresh } = usePoll(() => api.needsAttention(), [], 2000);
  const { now } = useAdmin();
  const [fix, setFix] = useState<{ id: string; name?: string } | null>(null);
  const groups = ORDER.map((k) => ({ k, items: (data ?? []).filter((i) => i.kind === k) })).filter((g) => g.items.length);
  const unknown = (data ?? []).filter((i) => !KIND[i.kind]);

  return (
    <Page title="Needs attention" sub="Things the automation can't fix on its own, most urgent first. Each one says what to do.">
      {error && !data && <ErrorNote error={error} onRetry={refresh} />}
      {!data && !error && <Skeleton className="h-48" />}
      {data && data.length === 0 && (
        <Empty title="Nothing needs you right now" icon={<CheckCheck size={20} className="text-ok" />}>
          Failed sends, bounced emails, wrong numbers and stuck families show up here the moment they happen.
        </Empty>
      )}
      <div className="space-y-6">
        {groups.map(({ k, items }) => {
          const meta = KIND[k];
          return (
            <section key={k}>
              <header className="mb-2 flex items-center gap-2">
                <meta.icon size={16} className="text-signal" aria-hidden />
                <h2 className="font-display text-[17px] font-semibold">{meta.label}</h2>
                <span className="rounded-full bg-signal-bg px-2 py-px text-[12px] font-semibold text-signal tnum">{items.length}</span>
                <span className="ml-2 hidden text-[12.5px] text-ink-3 md:inline">{meta.fix}</span>
              </header>
              <div className="panel divide-y divide-line-2 overflow-hidden">
                {items.map((i, n) => (
                  <motion.div
                    key={`${i.kind}-${i.enrollmentId}-${n}`}
                    layout
                    className={clsx("flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3", i.severity === "high" && "needs-person")}
                  >
                    <span className={clsx("rounded px-1.5 py-0.5 text-[11px] font-bold", i.severity === "high" ? "bg-signal text-white" : "bg-held-bg text-held")}>
                      {i.severity === "high" ? "Urgent" : "Soon"}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold">{i.studentName ? `${i.studentName}: ` : ""}{tidy(i.title)}</div>
                      <div className="text-[12.5px] text-ink-2 break-words">{tidy(i.detail)}</div>
                    </div>
                    <span className="text-[12.5px] text-ink-3 tnum">{istRelative(i.at, now)}</span>
                    {i.enrollmentId && ["invalid_number", "bounced_email", "failed_send"].includes(i.kind) && (
                      <button className="btn btn-sm btn-primary" onClick={() => setFix({ id: i.enrollmentId!, name: i.studentName })}>Fix contact</button>
                    )}
                    {i.enrollmentId && <Link to={`/admin/students/${i.enrollmentId}`} className="btn btn-sm">Open student</Link>}
                  </motion.div>
                ))}
              </div>
            </section>
          );
        })}
        {unknown.length > 0 && (
          <section className="panel divide-y divide-line-2">
            {unknown.map((i, n) => (
              <div key={n} className="flex items-center gap-3 px-4 py-3"><X size={14} className="text-signal" /><span className="flex-1">{i.title}: {i.detail}</span></div>
            ))}
          </section>
        )}
      </div>
      <FixContactModal open={!!fix} onClose={() => setFix(null)} enrollmentId={fix?.id ?? null} name={fix?.name} />
    </Page>
  );
}

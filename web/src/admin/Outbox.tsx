import { AnimatePresence, motion } from "framer-motion";
import { Inbox as InboxIcon } from "lucide-react";
import { useState } from "react";
import { api, usePoll } from "../lib/adminApi";
import { CHANNEL, ChannelTag, Empty, ErrorNote, MessagePreview, Skeleton, StatusChip, istRelative } from "../ui";
import { Page, templateLabel, useAdmin } from "./shared";

const FILTERS = [{ k: "", label: "All" }, ...Object.entries(CHANNEL).map(([k, v]) => ({ k, label: v.label }))];

export default function Outbox() {
  const [channel, setChannel] = useState("");
  const { data, error, refresh } = usePoll(() => api.outbox(channel || undefined), [channel], 2000);
  const { now } = useAdmin();

  return (
    <Page
      title="Outbox"
      sub="Every message the mock providers accepted, shown as the family would see it. Nothing here was really sent."
      actions={
        <div className="segs" role="group" aria-label="Channel">
          {FILTERS.map((f) => <button key={f.k} className="seg" aria-pressed={channel === f.k} onClick={() => setChannel(f.k)}>{f.label}</button>)}
        </div>
      }
    >
      {error && !data && <ErrorNote error={error} onRetry={refresh} />}
      {!data && !error && <div className="grid gap-4 md:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-40" />)}</div>}
      {data && data.length === 0 && (
        <Empty title={channel ? `No ${CHANNEL[channel as keyof typeof CHANNEL]?.label} messages yet` : "Nothing sent yet"} icon={<InboxIcon size={20} />}>
          Messages appear here as the worker sends them. If it's quiet hours, use <b>Jump to next scheduled action</b> to release what's held.
        </Empty>
      )}
      {data && data.length > 0 && (
        <div className="columns-1 gap-4 md:columns-2 2xl:columns-3">
          <AnimatePresence initial={false}>
            {data.map((o) => (
              <motion.article
                key={o.id}
                layout
                initial={{ opacity: 0, y: -12 }}
                animate={{ opacity: 1, y: 0 }}
                className="panel mb-4 break-inside-avoid p-3.5"
              >
                <header className="mb-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px]">
                  <ChannelTag channel={o.channel} />
                  <span className="font-semibold text-ink">{templateLabel(o.templateKey)}</span>
                  <span className="ml-auto"><StatusChip status={o.deliveryStatus || o.outcome} size="sm" /></span>
                  <span className="w-full text-ink-3 tnum">
                    {o.studentName ? `${o.studentName} · ` : ""}{o.toAddress} · {istRelative(o.acceptedAt, now)} IST
                  </span>
                </header>
                <div className={o.channel === "whatsapp" ? "rounded-lg bg-wa-wall p-3" : o.channel === "sms" ? "rounded-lg bg-[#f7f7f8] p-3" : ""}>
                  <MessagePreview channel={o.channel} body={o.body} to={o.toAddress} time={istRelative(o.acceptedAt, now).split(" ")[0]} delivered={o.deliveryStatus === "delivered"} />
                </div>
                {o.outcome && o.outcome !== o.deliveryStatus && <div className="mt-2 text-[12px] text-ink-3">Provider said: {o.outcome}</div>}
              </motion.article>
            ))}
          </AnimatePresence>
        </div>
      )}
    </Page>
  );
}

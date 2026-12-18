import clsx from "clsx";
import { AnimatePresence, motion } from "framer-motion";
import { CheckCheck, TriangleAlert, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

/* ---------- toasts ---------- */
type Toast = { id: number; tone: "ok" | "error" | "info"; text: string; detail?: string };
const ToastCtx = createContext<(t: Omit<Toast, "id">) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Toast[]>([]);
  const seq = useRef(0);
  const push = useCallback((t: Omit<Toast, "id">) => {
    const id = ++seq.current;
    setList((l) => [...l.slice(-3), { ...t, id }]);
    setTimeout(() => setList((l) => l.filter((x) => x.id !== id)), t.tone === "error" ? 7000 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-[360px] max-w-[calc(100vw-2rem)] flex-col gap-2" aria-live="polite">
        <AnimatePresence initial={false}>
          {list.map((t) => (
            <motion.div
              key={t.id}
              layout
              initial={{ opacity: 0, y: 16, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, x: 40 }}
              transition={{ type: "spring", stiffness: 420, damping: 32 }}
              className={clsx(
                "pointer-events-auto flex items-start gap-2.5 rounded-lg px-3.5 py-3 text-[13px] shadow-[0_12px_30px_-12px_rgba(26,32,48,.5)]",
                t.tone === "error" ? "bg-signal text-white" : "bg-ink text-white",
              )}
              role={t.tone === "error" ? "alert" : "status"}
            >
              {t.tone === "error" ? <TriangleAlert size={16} className="mt-px shrink-0" /> : <CheckCheck size={16} className="mt-px shrink-0 text-marigold-soft" />}
              <div className="min-w-0 flex-1">
                <div className="font-medium">{t.text}</div>
                {t.detail && <div className="mt-0.5 text-white/75 break-words">{t.detail}</div>}
              </div>
              <button aria-label="Dismiss" className="opacity-60 hover:opacity-100" onClick={() => setList((l) => l.filter((x) => x.id !== t.id))}>
                <X size={14} />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}

/* ---------- modal ---------- */
export function Modal({ open, onClose, title, children, width = 520 }: { open: boolean; onClose: () => void; title: string; children: ReactNode; width?: number }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[90] grid place-items-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-night/55 backdrop-blur-[2px]" onClick={onClose} />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className="relative max-h-[90vh] w-full overflow-y-auto rounded-xl bg-surface p-6 shadow-[0_40px_80px_-30px_rgba(20,24,58,.6)]"
            style={{ maxWidth: width }}
            initial={{ y: 24, scale: 0.98 }}
            animate={{ y: 0, scale: 1 }}
            exit={{ y: 12, opacity: 0 }}
            transition={{ type: "spring", stiffness: 380, damping: 30 }}
          >
            <div className="mb-4 flex items-start justify-between gap-4">
              <h2 className="font-display text-[22px] font-semibold leading-tight">{title}</h2>
              <button aria-label="Close" className="rounded p-1 text-ink-3 hover:text-ink" onClick={onClose}><X size={18} /></button>
            </div>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ---------- empty / loading / error ---------- */
export function Empty({ title, children, icon }: { title: string; children?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-1.5 rounded-[var(--radius-card)] border border-dashed border-line bg-surface/60 px-5 py-6 text-ink-2">
      {icon && <div className="text-ink-3 mb-1">{icon}</div>}
      <div className="font-semibold text-ink">{title}</div>
      {children && <div className="max-w-[60ch] text-[13px]">{children}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx("animate-pulse rounded bg-paper-2", className)} />;
}

export function ErrorNote({ error, onRetry }: { error: string; onRetry?: () => void }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-signal/30 bg-signal-wash px-4 py-3 text-[13px] text-signal" role="alert">
      <TriangleAlert size={16} className="shrink-0" />
      <span className="flex-1">{error}</span>
      {onRetry && <button className="btn btn-sm" onClick={onRetry}>Try again</button>}
    </div>
  );
}

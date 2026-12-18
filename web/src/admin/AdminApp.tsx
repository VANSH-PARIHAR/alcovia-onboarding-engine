import clsx from "clsx";
import { BookOpen, Columns3, GitBranch, Inbox, LayoutGrid, Settings2, Smartphone, TriangleAlert, House } from "lucide-react";
import { useState } from "react";
import { NavLink, Route, Routes } from "react-router-dom";
import { api, usePoll, type ClockInfo } from "../lib/adminApi";
import { ToastProvider } from "../ui";
import DemoBar from "./DemoBar";
import { PaymentModal, TrialModal } from "./Modals";
import { Ctx } from "./shared";
import Pipeline from "./Pipeline";
import StudentPage from "./StudentPage";
import Outbox from "./Outbox";
import Attention from "./Attention";
import SettingsPage from "./SettingsPage";
import Questions from "./Questions";
import OverviewPage from "./OverviewPage";

export default function AdminApp() {
  return (
    <ToastProvider>
      <Shell />
    </ToastProvider>
  );
}

function Shell() {
  const ov = usePoll(() => api.overview(), [], 2000);
  const [override, setOverride] = useState<ClockInfo | null>(null);
  const [trial, setTrial] = useState(false);
  const [payment, setPayment] = useState(false);

  // A clock returned by an action wins until the next poll catches up.
  const polled = ov.data?.clock ?? null;
  const clock = override && (!polled || Date.parse(override.now) > Date.parse(polled.now) + 5000) ? override : polled ?? override;
  const attention = ov.data?.needsAttentionCount ?? 0;

  const nav = [
    { to: "/admin", end: true, label: "Pipeline", icon: Columns3 },
    { to: "/admin/overview", label: "Overview", icon: LayoutGrid },
    { to: "/admin/attention", label: "Needs attention", icon: TriangleAlert, badge: attention },
    { to: "/admin/outbox", label: "Outbox", icon: Inbox },
    { to: "/admin/settings", label: "Settings", icon: Settings2 },
    { to: "/admin/questions", label: "Questions", icon: GitBranch },
  ];

  return (
    <Ctx.Provider
      value={{
        overview: ov.data,
        overviewError: ov.error,
        clock,
        now: clock?.now ?? new Date().toISOString(),
        setClock: setOverride,
        openTrial: () => setTrial(true),
        openPayment: () => setPayment(true),
      }}
    >
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-surface focus:px-3 focus:py-2">Skip to content</a>
      <div className="min-h-screen bg-paper">
        <DemoBar />
        <div className="mx-auto flex max-w-[1600px]">
          <nav className="sticky top-[118px] hidden h-[calc(100vh-118px)] w-[208px] shrink-0 flex-col border-r border-line px-3 py-5 md:flex" aria-label="Admin">
            <div className="mb-6 px-2">
              <div className="font-display text-[22px] font-bold leading-none tracking-tight">alcovia</div>
              <div className="mt-1 text-[12px] text-ink-3">Onboarding desk</div>
            </div>
            <ul className="space-y-0.5">
              {nav.map((n) => (
                <li key={n.to}>
                  <NavLink
                    to={n.to}
                    end={n.end}
                    className={({ isActive }) =>
                      clsx(
                        "flex items-center gap-2.5 rounded-md px-2.5 py-[7px] text-[13.5px] transition-colors",
                        isActive ? "bg-ink font-medium text-white" : "text-ink-2 hover:bg-paper-2 hover:text-ink",
                      )
                    }
                  >
                    <n.icon size={16} aria-hidden />
                    <span className="flex-1">{n.label}</span>
                    {!!n.badge && <span className="rounded-full bg-signal px-1.5 py-px text-[11px] font-bold text-white tnum" aria-label={`${n.badge} items`}>{n.badge}</span>}
                  </NavLink>
                </li>
              ))}
            </ul>
            <div className="mt-8 px-2.5 text-[12px] font-semibold text-ink-3">What families see</div>
            <ul className="mt-1.5 space-y-0.5 text-[13px]">
              <li><a href="/" className="flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-ink-2 hover:bg-paper-2"><House size={15} /> Landing page</a></li>
              <li><a href="/student" className="flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-ink-2 hover:bg-paper-2"><Smartphone size={15} /> Student app</a></li>
              <li><a href="/how-it-works" className="flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-ink-2 hover:bg-paper-2"><BookOpen size={15} /> How it works</a></li>
            </ul>
            <div className="mt-auto px-2.5 text-[11.5px] leading-snug text-ink-3">
              {ov.error && !ov.data ? <span className="font-semibold text-signal">{ov.error}</span> : "Admin sign-in is mocked for this demo."}
            </div>
          </nav>
          {/* mobile nav */}
          <main id="main" className="min-w-0 flex-1">
            <div className="flex gap-1 overflow-x-auto border-b border-line px-4 py-2 md:hidden">
              {nav.map((n) => (
                <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => clsx("whitespace-nowrap rounded px-2.5 py-1 text-[13px]", isActive ? "bg-ink text-white" : "text-ink-2")}>{n.label}</NavLink>
              ))}
            </div>
            <Routes>
                <Route index element={<Pipeline />} />
                <Route path="overview" element={<OverviewPage />} />
                <Route path="attention" element={<Attention />} />
                <Route path="outbox" element={<Outbox />} />
                <Route path="settings" element={<SettingsPage />} />
                <Route path="questions" element={<Questions />} />
                <Route path="students/:id" element={<StudentPage />} />
                <Route path="*" element={<Pipeline />} />
              </Routes>
          </main>
        </div>
      </div>
      <TrialModal open={trial} onClose={() => setTrial(false)} />
      <PaymentModal open={payment} onClose={() => setPayment(false)} />
    </Ctx.Provider>
  );
}

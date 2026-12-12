"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  ChevronsUpDown,
  Cpu,
  Container as ContainerIcon,
  Terminal,
  X,
} from "lucide-react";
import { useEffect } from "react";
import { NAV_ITEMS, VIEW_META } from "@/lib/navigation";
import type { ServerStats, ViewId } from "@/lib/types";

interface SidebarProps {
  view: ViewId;
  onNavigate: (view: ViewId) => void;
  stats: ServerStats | null;
  connected: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

function SidebarContent({
  view,
  onNavigate,
  stats,
  connected,
  onCloseMobile,
  mobile = false,
}: Omit<SidebarProps, "mobileOpen"> & { mobile?: boolean }) {
  const activeBuilds =
    (stats?.runningDeployments ?? 0) + (stats?.queuedDeployments ?? 0);

  return (
    <aside className="flex h-full w-[264px] flex-col border-r border-white/[0.07] bg-[#08080a]/95 backdrop-blur-xl">
      <div className="flex h-16 items-center justify-between gap-3 border-b border-white/[0.05] px-4">
        <button
          type="button"
          onClick={() => {
            onNavigate("dashboard");
            onCloseMobile();
          }}
          className="flex min-w-0 items-center gap-3 rounded-lg text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50"
        >
          <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-emerald-400/20 bg-gradient-to-br from-emerald-400/20 to-emerald-600/5 text-emerald-400 shadow-glow">
            <Terminal className="h-[18px] w-[18px]" strokeWidth={2} />
            <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full border border-zinc-950 bg-emerald-400" />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold tracking-tight text-zinc-100">
              DeployDeck
            </span>
            <span className="block text-[9px] font-medium uppercase tracking-[0.22em] text-zinc-600">
              Self-hosted CI/CD
            </span>
          </span>
        </button>

        {mobile ? (
          <button
            type="button"
            onClick={onCloseMobile}
            className="icon-button shrink-0"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        ) : (
          <span className="rounded border border-white/10 bg-white/[0.03] px-1.5 py-0.5 font-mono text-[9px] text-zinc-500">
            v1.0
          </span>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-5">
        <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-600">
          Operations
        </p>

        <nav className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const active = view === item.id;
            const Icon = item.icon;
            const badge =
              item.id === "containers"
                ? stats?.runningContainers
                : item.id === "history"
                  ? activeBuilds
                  : undefined;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onNavigate(item.id);
                  onCloseMobile();
                }}
                className={`group relative flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[13px] font-medium transition duration-200 ${
                  active
                    ? "bg-gradient-to-r from-emerald-500/[0.12] to-transparent text-zinc-100"
                    : "text-zinc-500 hover:bg-white/[0.035] hover:text-zinc-200"
                }`}
              >
                {active ? (
                  <motion.span
                    layoutId={mobile ? "sidebar-active-bar-mobile" : "sidebar-active-bar"}
                    className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.65)]"
                  />
                ) : null}
                <Icon
                  className={`h-[17px] w-[17px] shrink-0 transition ${
                    active ? "text-emerald-400" : "text-zinc-600 group-hover:text-zinc-400"
                  }`}
                  strokeWidth={1.9}
                />
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {badge && badge > 0 ? (
                  <span
                    className={`flex h-5 min-w-5 items-center justify-center rounded-md border px-1 font-mono text-[10px] ${
                      item.id === "history"
                        ? "border-sky-500/20 bg-sky-500/10 text-sky-300"
                        : "border-white/10 bg-white/[0.04] text-zinc-400"
                    }`}
                  >
                    {badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        <div className="mx-1 mt-7 rounded-xl border border-white/[0.07] bg-gradient-to-b from-white/[0.035] to-transparent p-3.5">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-md border border-sky-500/20 bg-sky-500/10 text-sky-400">
              <Activity className="h-3 w-3" />
            </span>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
              Build engine
            </p>
          </div>
          <div className="mt-3 flex items-center justify-between text-[11px]">
            <span className="text-zinc-500">Active builds</span>
            <span className="font-mono text-zinc-300">{activeBuilds}</span>
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px]">
            <span className="text-zinc-500">Running containers</span>
            <span className="font-mono text-zinc-300">{stats?.runningContainers ?? "—"}</span>
          </div>
          <div className="mt-3 h-1 overflow-hidden rounded-full bg-white/[0.05]">
            <motion.div
              className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-sky-400"
              initial={{ width: "0%" }}
              animate={{
                width: `${Math.min(100, 35 + activeBuilds * 22 + (stats?.runningContainers ?? 0) * 4)}%`,
              }}
              transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
            />
          </div>
        </div>

        <div className="mx-1 mt-4 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-600">
              Control plane
            </span>
            <span className="relative flex h-2 w-2">
              {connected ? (
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-50" />
              ) : null}
              <span
                className={`relative inline-flex h-2 w-2 rounded-full ${
                  connected ? "bg-emerald-400" : "bg-rose-400"
                }`}
              />
            </span>
          </div>
          <div className="mt-2 flex items-center gap-1.5">
            <Cpu className="h-3 w-3 shrink-0 text-zinc-600" />
            <p className="truncate font-mono text-[11px] text-zinc-400" title={stats?.hostname}>
              {stats?.hostname || "connecting…"}
            </p>
          </div>
          <div className="mt-2.5 space-y-1.5 text-[10px]">
            <div className="flex items-center justify-between">
              <span className="text-zinc-600">Docker engine</span>
              <span
                className={
                  stats?.docker.available
                    ? "text-emerald-400"
                    : stats
                      ? "text-amber-400"
                      : "text-zinc-600"
                }
                title={stats?.docker.error || undefined}
              >
                {stats?.docker.available ? "ready" : stats ? "offline" : "checking"}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-zinc-600">Realtime link</span>
              <span className={connected ? "text-emerald-400" : "text-rose-400"}>
                {connected ? "live" : "offline"}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-zinc-600">Node agent</span>
              <span className="text-zinc-400">{stats?.nodeVersion || "—"}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="border-t border-white/[0.05] p-4">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] text-zinc-400">
            <ContainerIcon className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11px] font-medium text-zinc-300">
              {VIEW_META[view].eyebrow}
            </p>
            <p className="text-[10px] text-zinc-600">Docker · Node · SQLite</p>
          </div>
          <ChevronsUpDown className="h-3.5 w-3.5 text-zinc-700" />
        </div>
      </div>
    </aside>
  );
}

export default function Sidebar({
  view,
  onNavigate,
  stats,
  connected,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  useEffect(() => {
    if (!mobileOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseMobile();
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileOpen, onCloseMobile]);

  return (
    <>
      <div className="fixed inset-y-0 left-0 z-40 hidden md:block">
        <SidebarContent
          view={view}
          onNavigate={onNavigate}
          stats={stats}
          connected={connected}
          onCloseMobile={onCloseMobile}
        />
      </div>

      <AnimatePresence>
        {mobileOpen ? (
          <div className="fixed inset-0 z-[70] md:hidden">
            <motion.button
              type="button"
              aria-label="Close navigation"
              className="absolute inset-0 bg-black/70 backdrop-blur-sm"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={onCloseMobile}
            />
            <motion.div
              className="absolute inset-y-0 left-0"
              initial={{ x: -300 }}
              animate={{ x: 0 }}
              exit={{ x: -300 }}
              transition={{ type: "spring", stiffness: 360, damping: 34 }}
            >
              <SidebarContent
                view={view}
                onNavigate={onNavigate}
                stats={stats}
                connected={connected}
                onCloseMobile={onCloseMobile}
                mobile
              />
            </motion.div>
          </div>
        ) : null}
      </AnimatePresence>
    </>
  );
}

"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Cpu, Menu, MemoryStick, RefreshCw, Terminal, TriangleAlert, Wifi, WifiOff } from "lucide-react";
import { useState } from "react";
import { VIEW_META } from "@/lib/navigation";
import type { ServerStats, ViewId } from "@/lib/types";
import NotificationBell from "./notification-bell";

interface HeaderProps {
  view: ViewId;
  stats: ServerStats | null;
  statsError: string | null;
  connected: boolean;
  connectionError: string | null;
  onMenuClick: () => void;
  onRetryStats: () => void;
}

function HealthPill({
  icon: Icon,
  label,
  value,
  barClass,
}: {
  icon: typeof Cpu;
  label: string;
  value: number | null;
  barClass: string;
}) {
  return (
    <div className="flex min-w-[108px] items-center gap-2.5 rounded-lg border border-white/[0.07] bg-white/[0.02] px-2.5 py-1.5">
      <Icon className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[9px] font-medium uppercase tracking-[0.12em] text-zinc-600">
            {label}
          </span>
          <span className="font-mono text-[10px] text-zinc-300">
            {value === null ? "—" : `${value.toFixed(0)}%`}
          </span>
        </div>
        <div className="mt-1 h-0.5 overflow-hidden rounded-full bg-white/[0.06]">
          <motion.div
            className={`h-full rounded-full ${barClass}`}
            initial={{ width: "0%" }}
            animate={{ width: `${Math.min(100, Math.max(0, value ?? 0))}%` }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          />
        </div>
      </div>
    </div>
  );
}

export default function Header({
  view,
  stats,
  statsError,
  connected,
  connectionError,
  onMenuClick,
  onRetryStats,
}: HeaderProps) {
  const meta = VIEW_META[view];
  const [retrying, setRetrying] = useState(false);

  const retry = () => {
    setRetrying(true);
    onRetryStats();
    window.setTimeout(() => setRetrying(false), 900);
  };

  return (
    <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-[#070709]/85 backdrop-blur-xl">
      <div className="flex h-16 items-center gap-3 px-4 md:px-6">
        <button
          type="button"
          onClick={onMenuClick}
          className="icon-button md:hidden"
          aria-label="Open navigation"
        >
          <Menu className="h-4 w-4" />
        </button>

        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="hidden text-[9px] font-semibold uppercase tracking-[0.2em] text-emerald-500/70 sm:inline">
              {meta.eyebrow}
            </span>
            <span className="hidden h-1 w-1 rounded-full bg-zinc-700 sm:inline" />
            <span className="hidden font-mono text-[9px] uppercase tracking-wider text-zinc-600 sm:inline">
              {connected ? "sync active" : "sync paused"}
            </span>
          </div>
          <h1 className="truncate text-[15px] font-semibold tracking-tight text-zinc-100 md:text-base">
            {meta.title}
          </h1>
        </div>

        <div className="ml-auto flex items-center gap-2.5">
          <div className="hidden items-center gap-2 lg:flex">
            <HealthPill
              icon={Cpu}
              label="CPU"
              value={stats?.cpuUsage ?? null}
              barClass="bg-gradient-to-r from-emerald-500 to-emerald-300"
            />
            <HealthPill
              icon={MemoryStick}
              label="RAM"
              value={stats?.memoryUsage ?? null}
              barClass="bg-gradient-to-r from-sky-500 to-sky-300"
            />
          </div>

          <div
            className={`hidden items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] sm:flex ${
              connected
                ? "border-emerald-500/20 bg-emerald-500/[0.06] text-emerald-400"
                : "border-rose-500/20 bg-rose-500/[0.06] text-rose-400"
            }`}
            title={connectionError || (connected ? "Realtime connection is live" : "Reconnecting")}
          >
            {connected ? (
              <>
                <Wifi className="h-3 w-3" />
                <span className="relative flex h-1.5 w-1.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-50" />
                  <span className="relative h-1.5 w-1.5 rounded-full bg-emerald-400" />
                </span>
              </>
            ) : (
              <>
                <WifiOff className="h-3 w-3" />
                Offline
              </>
            )}
          </div>

          <div className="hidden h-7 w-px bg-white/[0.07] sm:block" />

          <NotificationBell />

          <div
            className="hidden h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-gradient-to-br from-zinc-700/60 to-zinc-900 text-zinc-400 sm:flex"
            title={stats ? `Connected to ${stats.hostname}` : "Self-hosted control plane"}
          >
            <Terminal className="h-4 w-4" />
          </div>
        </div>
      </div>

      <AnimatePresence>
        {statsError ? (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden border-t border-rose-500/15 bg-rose-500/[0.05]"
          >
            <div className="flex items-center gap-2 px-4 py-2 md:px-6">
              <TriangleAlert className="h-3.5 w-3.5 shrink-0 text-rose-400" />
              <p className="min-w-0 flex-1 truncate text-[11px] text-rose-300/90" title={statsError}>
                {statsError}
              </p>
              <button
                type="button"
                onClick={retry}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-rose-500/20 bg-rose-500/10 px-2 py-1 text-[10px] font-medium text-rose-300 transition hover:bg-rose-500/15"
              >
                <RefreshCw className={`h-3 w-3 ${retrying ? "animate-spin" : ""}`} />
                Retry
              </button>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </header>
  );
}

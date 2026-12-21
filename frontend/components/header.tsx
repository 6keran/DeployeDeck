"use client";

import { ChevronRight, LogOut, Menu, RefreshCw, TriangleAlert, User } from "lucide-react";
import { useState } from "react";
import { VIEW_META } from "@/lib/navigation";
import type { AuthUser, ServerStats, ViewId } from "@/lib/types";
import NotificationBell from "./notification-bell";

interface HeaderProps {
  view: ViewId;
  projectName?: string | null;
  user?: AuthUser | null;
  stats: ServerStats | null;
  statsError: string | null;
  connected: boolean;
  connectionError: string | null;
  onMenuClick: () => void;
  onRetryStats: () => void;
  onLogout?: () => void;
}

function toneFor(value: number | null): string {
  if (value === null) return "bg-dim";
  if (value >= 85) return "bg-danger";
  if (value >= 70) return "bg-warn";
  return "bg-accent";
}

function MiniMetric({
  label,
  value,
}: {
  label: string;
  value: number | null;
}) {
  const pct = value === null ? "--" : `${value.toFixed(0)}%`;

  return (
    <div className="w-[76px]">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] text-dim">{label}</span>
        <span className="font-mono text-[10px] tabular-nums text-muted">{pct}</span>
      </div>
      <div className="mt-1.5 h-[3px] overflow-hidden rounded-full bg-white/[0.06]">
        <div
          className={`h-full rounded-full transition-[width] duration-500 ${toneFor(value)}`}
          style={{ width: `${Math.min(100, Math.max(0, value ?? 0))}%` }}
        />
      </div>
    </div>
  );
}

export default function Header({
  view,
  projectName,
  user,
  stats,
  statsError,
  connected,
  connectionError,
  onMenuClick,
  onRetryStats,
  onLogout,
}: HeaderProps) {
  const meta = VIEW_META[view];
  const [retrying, setRetrying] = useState(false);

  const retry = () => {
    setRetrying(true);
    onRetryStats();
    window.setTimeout(() => setRetrying(false), 900);
  };

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-canvas/85 backdrop-blur-md">
      <div className="flex h-14 items-center gap-3 px-4 sm:px-6">
        <button
          type="button"
          onClick={onMenuClick}
          className="icon-btn md:hidden"
          aria-label="Open navigation"
        >
          <Menu className="h-4 w-4" />
        </button>

        <div className="flex min-w-0 items-center gap-2 text-[12px]">
          <span className="hidden text-dim sm:inline">DeployDeck</span>
          <ChevronRight className="hidden h-3 w-3 text-line-strong sm:inline" />
          <span className="truncate font-medium text-fg">{meta.label}</span>
          {projectName ? (
            <>
              <ChevronRight className="h-3 w-3 text-line-strong" />
              <span className="truncate font-mono text-accent">{projectName}</span>
            </>
          ) : null}
        </div>

        <div className="ml-auto flex items-center gap-3">
          <div className="hidden items-center gap-4 border-r border-line pr-4 lg:flex">
            <MiniMetric label="CPU" value={stats?.cpuUsage ?? null} />
            <MiniMetric label="RAM" value={stats?.memoryUsage ?? null} />
            <MiniMetric label="DISK" value={stats?.diskUsage ?? null} />
          </div>

          <span
            className={`hidden items-center gap-1.5 rounded-md border border-line bg-panel px-2 py-1 text-[10.5px] sm:inline-flex ${
              connected ? "text-muted" : "text-danger"
            }`}
            title={connectionError || (connected ? "Realtime connection active" : "Reconnecting")}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                connected ? "bg-accent" : "animate-pulse bg-danger"
              }`}
            />
            {connected ? "Live" : "Offline"}
          </span>

          <NotificationBell />

          {user ? (
            <div className="flex items-center gap-2 border-l border-line pl-3">
              <span className="hidden items-center gap-1.5 rounded-md border border-line bg-panel px-2 py-1 font-mono text-[10.5px] text-muted sm:inline-flex">
                <User className="h-3 w-3 text-accent" />
                {user.username}
              </span>
              {onLogout ? (
                <button
                  type="button"
                  onClick={onLogout}
                  className="btn-secondary h-7 px-2.5 text-[11px] hover:border-danger/30 hover:text-danger"
                  title="Logout"
                  aria-label="Logout"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Logout</span>
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {statsError ? (
        <div className="border-t border-danger/15 bg-danger/[0.045]">
          <div className="flex items-center gap-2 px-4 py-2 sm:px-6">
            <TriangleAlert className="h-3.5 w-3.5 shrink-0 text-danger" />
            <p className="min-w-0 flex-1 truncate text-[11px] text-danger/90" title={statsError}>
              {statsError}
            </p>
            <button
              type="button"
              onClick={retry}
              className="inline-flex shrink-0 items-center gap-1.5 text-[10.5px] font-medium text-danger transition hover:text-[#fca5a5]"
            >
              <RefreshCw className={`h-3 w-3 ${retrying ? "animate-spin" : ""}`} />
              Retry
            </button>
          </div>
        </div>
      ) : null}
    </header>
  );
}

"use client";

import { LogOut, Menu, RefreshCw, TriangleAlert, User } from "lucide-react";
import { useState } from "react";
import { NAV_ITEMS } from "@/lib/navigation";
import type { AuthUser, ServerStats, ViewId } from "@/lib/types";
import Logo from "./logo";
import NotificationBell from "./notification-bell";

interface HeaderProps {
  view: ViewId;
  onNavigate: (view: ViewId) => void;
  user?: AuthUser | null;
  stats: ServerStats | null;
  statsError: string | null;
  connected: boolean;
  connectionError: string | null;
  onMenuClick: () => void;
  onRetryStats: () => void;
  onLogout?: () => void;
}

export default function Header({
  view,
  onNavigate,
  user,
  stats,
  statsError,
  connected,
  connectionError,
  onMenuClick,
  onRetryStats,
  onLogout,
}: HeaderProps) {
  const [retrying, setRetrying] = useState(false);

  const retry = () => {
    setRetrying(true);
    onRetryStats();
    window.setTimeout(() => setRetrying(false), 900);
  };

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-canvas/90 backdrop-blur-md">
      <div className="mx-auto flex h-14 w-full max-w-[1320px] items-center gap-4 px-4 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={onMenuClick}
          className="icon-btn md:hidden"
          aria-label="Open navigation"
        >
          <Menu className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate("projects")}
          className="flex shrink-0 items-center gap-2.5 text-left"
        >
          <Logo />
          <span className="text-[14px] font-semibold text-fg">
            DeployeDeck
          </span>
        </button>

        <nav
          aria-label="Primary navigation"
          className="hidden items-center gap-1 border-l border-line pl-4 md:flex"
        >
          {NAV_ITEMS.map((item) => {
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`h-8 rounded-lg px-3 text-[13px] font-medium transition-colors duration-150 ${
                  active
                    ? "bg-white/[0.07] text-fg"
                    : "text-muted hover:bg-white/[0.03] hover:text-fg"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-3">
          {stats ? (
            <div className="hidden items-center gap-3 font-mono text-[12px] tabular-nums text-dim lg:flex">
              <span>CPU {stats.cpuUsage.toFixed(0)}%</span>
              <span>RAM {stats.memoryUsage.toFixed(0)}%</span>
            </div>
          ) : null}

          <span
            className={`hidden items-center gap-1.5 rounded-md border border-line bg-panel px-2.5 py-1 text-[12px] sm:inline-flex ${
              connected ? "text-muted" : "text-danger"
            }`}
            title={connectionError || (connected ? "Realtime connection active" : "Reconnecting")}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                connected ? "bg-emerald-400" : "bg-danger"
              }`}
            />
            {connected ? "Connected" : "Offline"}
          </span>

          <NotificationBell />

          {user ? (
            <div className="flex items-center gap-2 border-l border-line pl-3">
              <span className="hidden items-center gap-1.5 rounded-md border border-line bg-panel px-2.5 py-1 font-mono text-[12px] text-muted sm:inline-flex">
                <User className="h-3.5 w-3.5 text-accent" strokeWidth={1.5} />
                {user.username}
              </span>
              {onLogout ? (
                <button
                  type="button"
                  onClick={onLogout}
                  className="icon-btn h-8 w-8 hover:border-danger/30 hover:text-danger"
                  title="Sign out"
                  aria-label="Sign out"
                >
                  <LogOut className="h-4 w-4" strokeWidth={1.5} />
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {statsError ? (
        <div className="border-t border-danger/15 bg-danger/[0.045]">
          <div className="mx-auto flex w-full max-w-[1320px] items-center gap-2 px-4 py-2 sm:px-6 lg:px-8">
            <TriangleAlert className="h-3.5 w-3.5 shrink-0 text-danger" />
            <p className="min-w-0 flex-1 truncate text-[11px] text-danger/90" title={statsError}>
              {statsError}
            </p>
            <button
              type="button"
              onClick={retry}
              className="inline-flex shrink-0 items-center gap-1 text-[10.5px] font-medium text-danger hover:text-[#fca5a5]"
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

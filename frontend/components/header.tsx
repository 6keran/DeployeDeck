"use client";

import {
  ChevronRight,
  Github,
  LogOut,
  Menu,
  RefreshCw,
  Search,
  Trash2,
  TriangleAlert,
  User,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { NAV_ITEMS, VIEW_META } from "@/lib/navigation";
import type {
  AuthUser,
  GitHubConnectionStatus,
  ServerStats,
  SystemMetrics,
  ViewId,
} from "@/lib/types";
import Logo from "./logo";
import NotificationBell from "./notification-bell";

interface HeaderProps {
  view: ViewId;
  onNavigate: (view: ViewId) => void;
  projectName?: string | null;
  searchQuery?: string;
  onSearchChange?: (value: string) => void;
  onOpenCommandPalette?: () => void;
  onRequestPrune?: () => void;
  pruningDocker?: boolean;
  githubStatus?: GitHubConnectionStatus | null;
  user?: AuthUser | null;
  stats: ServerStats | null;
  metrics: SystemMetrics | null;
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
  projectName,
  searchQuery = "",
  onSearchChange,
  onOpenCommandPalette,
  onRequestPrune,
  pruningDocker = false,
  githubStatus,
  user,
  stats,
  metrics,
  statsError,
  connected,
  connectionError,
  onMenuClick,
  onRetryStats,
  onLogout,
}: HeaderProps) {
  const meta = VIEW_META[view];
  const [retrying, setRetrying] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      searchInputRef.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const retry = () => {
    setRetrying(true);
    onRetryStats();
    window.setTimeout(() => setRetrying(false), 900);
  };

  const cpuVal = metrics?.cpuPercent ?? stats?.cpuUsage ?? null;
  const ramVal = metrics?.ramPercent ?? stats?.memoryUsage ?? null;
  const diskVal = metrics?.diskPercent ?? stats?.diskUsage ?? null;

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-chrome">
      <div className="mx-auto flex h-14 w-full max-w-[1440px] items-center gap-3 px-4 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={onMenuClick}
          className="icon-btn lg:hidden"
          aria-label="Open navigation"
        >
          <Menu className="h-4 w-4" strokeWidth={1.75} />
        </button>

        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate("projects")}
            className="flex shrink-0 items-center gap-2.5 rounded-md text-left"
          >
            <Logo className="h-7 w-7" />
            <span className="text-[13.5px] font-semibold tracking-tight text-fg">
              DeployeDeck
            </span>
          </button>

          <span className="hidden text-line-strong sm:inline">/</span>
          <span className="hidden truncate text-[13px] font-medium text-muted sm:inline">
            {meta.label}
          </span>
          {projectName ? (
            <>
              <ChevronRight className="hidden h-3.5 w-3.5 text-dim sm:inline" strokeWidth={1.75} />
              <span className="hidden truncate font-mono text-[12.5px] font-medium text-fg sm:inline">
                {projectName}
              </span>
            </>
          ) : null}
        </div>

        <nav
          aria-label="Primary navigation"
          className="hidden items-center gap-0.5 border-l border-line pl-3 lg:flex"
        >
          {NAV_ITEMS.map((item) => {
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`h-8 rounded-md px-2.5 text-[12.5px] font-medium transition-colors duration-150 ${
                  active
                    ? "bg-raised text-fg"
                    : "text-muted hover:bg-raised/70 hover:text-fg"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-2">
          {onSearchChange ? (
            <div className="relative hidden w-44 md:block xl:w-56">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-dim"
                strokeWidth={1.75}
              />
              <input
                ref={searchInputRef}
                value={searchQuery}
                onChange={(e) => {
                  onSearchChange(e.target.value);
                  if (view !== "projects") onNavigate("projects");
                }}
                placeholder="Search projects..."
                aria-label="Search projects"
                className="h-8 w-full rounded-md border border-line bg-raised pl-8 pr-8 text-[12px] text-fg transition-colors duration-150 placeholder:text-dim hover:border-line-strong focus:border-[#fafafa] focus:ring-1 focus:ring-[#52525b]"
                autoComplete="off"
                spellCheck={false}
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => onSearchChange("")}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-dim transition-colors duration-150 hover:text-fg"
                >
                  <X className="h-3 w-3" strokeWidth={1.75} />
                </button>
              ) : (
                <kbd
                  aria-hidden="true"
                  className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[10px] leading-none text-dim"
                >
                  /
                </kbd>
              )}
            </div>
          ) : null}

          {onOpenCommandPalette ? (
            <button
              type="button"
              onClick={onOpenCommandPalette}
              className="hidden h-8 items-center gap-1.5 rounded-md border border-line bg-panel px-2 text-[11px] font-medium text-muted transition-colors duration-150 hover:border-line-strong hover:bg-raised hover:text-fg sm:inline-flex"
              title="Open Command Palette (Ctrl+K)"
            >
              <Search className="h-3 w-3 text-dim" strokeWidth={1.75} />
              <kbd className="font-mono text-[10px] text-dim">Ctrl K</kbd>
            </button>
          ) : null}

          <div
            className="hidden items-center gap-2 rounded-md border border-line bg-panel px-2.5 py-1 font-mono text-[11px] tabular-nums text-muted lg:inline-flex"
            title={
              connectionError ||
              `EC2 ${connected ? "Online" : "Offline"} · CPU ${cpuVal !== null ? `${cpuVal.toFixed(0)}%` : "--"} · RAM ${ramVal !== null ? `${ramVal.toFixed(0)}%` : "--"} · Disk ${diskVal !== null ? `${diskVal.toFixed(0)}%` : "--"}`
            }
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                connected ? "bg-[#22c55e]" : "bg-[#ef4444]"
              }`}
            />
            <span className="font-sans text-[11px] font-medium text-fg">
              EC2 · {connected ? "Online" : "Offline"}
            </span>
            <span className="hidden text-line-strong xl:inline">|</span>
            <span className="hidden xl:inline">
              CPU {cpuVal !== null ? `${cpuVal.toFixed(0)}%` : "--"}
            </span>
            <span className="hidden text-line-strong xl:inline">·</span>
            <span className="hidden xl:inline">
              RAM {ramVal !== null ? `${ramVal.toFixed(0)}%` : "--"}
            </span>
            <span className="hidden text-line-strong xl:inline">·</span>
            <span className="hidden xl:inline">
              Disk {diskVal !== null ? `${diskVal.toFixed(0)}%` : "--"}
            </span>
            {onRequestPrune ? (
              <>
                <span className="hidden text-line-strong xl:inline">|</span>
                <button
                  type="button"
                  onClick={onRequestPrune}
                  disabled={pruningDocker}
                  className="hidden items-center gap-1 text-[10.5px] font-sans font-medium text-muted transition-colors duration-150 hover:text-fg disabled:opacity-50 xl:inline-flex"
                  title="Prune unused Docker images and build cache"
                >
                  <Trash2 className="h-3 w-3 text-dim" strokeWidth={1.75} />
                  {pruningDocker ? "Pruning…" : "Prune"}
                </button>
              </>
            ) : null}
          </div>

          <span
            className="hidden items-center gap-1.5 rounded-md border border-line bg-panel px-2.5 py-1 font-mono text-[11px] text-muted md:inline-flex"
            title={
              githubStatus?.connected
                ? `Connected to GitHub as @${githubStatus.username}`
                : "GitHub OAuth not connected (connect inside New Project)"
            }
          >
            <Github className="h-3.5 w-3.5 text-dim" strokeWidth={1.75} />
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                githubStatus?.connected ? "bg-[#22c55e]" : "bg-[#71717a]"
              }`}
            />
            <span className="max-w-[110px] truncate">
              {githubStatus?.connected ? `@${githubStatus.username || "github"}` : "No GitHub"}
            </span>
          </span>

          <NotificationBell />

          {user ? (
            <div className="flex items-center gap-2 border-l border-line pl-2">
              <span className="hidden items-center gap-1.5 rounded-md border border-line bg-panel px-2 py-1 font-mono text-[11px] text-muted sm:inline-flex">
                <User className="h-3.5 w-3.5 text-dim" strokeWidth={1.75} />
                {user.username}
              </span>
              {onLogout ? (
                <button
                  type="button"
                  onClick={onLogout}
                  className="btn-secondary h-8 px-2.5 text-[11.5px] hover:border-danger/35 hover:text-danger"
                  title="Logout"
                  aria-label="Logout"
                >
                  <LogOut className="h-[15px] w-[15px]" strokeWidth={1.75} />
                  <span>Logout</span>
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {statsError ? (
        <div className="border-t border-danger/20 bg-danger/[0.04]">
          <div className="mx-auto flex w-full max-w-[1440px] items-center gap-2 px-4 py-2 sm:px-6 lg:px-8">
            <TriangleAlert className="h-3.5 w-3.5 shrink-0 text-danger" strokeWidth={1.75} />
            <p className="min-w-0 flex-1 truncate text-[11.5px] text-danger/90" title={statsError}>
              {statsError}
            </p>
            <button
              type="button"
              onClick={retry}
              className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-medium text-danger transition-colors duration-150 hover:text-fg"
            >
              <RefreshCw className={`h-3 w-3 ${retrying ? "animate-spin" : ""}`} strokeWidth={1.75} />
              Retry
            </button>
          </div>
        </div>
      ) : null}
    </header>
  );
}

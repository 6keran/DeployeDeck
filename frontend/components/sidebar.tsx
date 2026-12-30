"use client";

import { useEffect } from "react";
import { LogOut, Server, User, X } from "lucide-react";
import { NAV_ITEMS } from "@/lib/navigation";
import type { AuthUser, ServerStats, ViewId } from "@/lib/types";
import Logo from "./logo";

interface SidebarProps {
  view: ViewId;
  onNavigate: (view: ViewId) => void;
  stats: ServerStats | null;
  user?: AuthUser | null;
  connected: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onLogout?: () => void;
}

function StatusLine({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: "ok" | "warn" | "muted";
}) {
  const dot =
    tone === "ok" ? "bg-accent" : tone === "warn" ? "bg-warn" : "bg-dim";

  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-[11px] text-muted">{label}</span>
      <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-fg">
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} />
        <span className="truncate">{value}</span>
      </span>
    </div>
  );
}

function SidebarContent({
  view,
  onNavigate,
  stats,
  user,
  connected,
  onCloseMobile,
  onLogout,
  mobile = false,
}: Omit<SidebarProps, "mobileOpen"> & { mobile?: boolean }) {
  const activeBuilds =
    (stats?.runningDeployments ?? 0) + (stats?.queuedDeployments ?? 0);
  const dockerReady = stats?.docker.available ?? false;

  return (
    <aside className="flex h-full w-[256px] flex-col border-r border-line bg-chrome">
      <div className="flex h-14 items-center gap-2.5 border-b border-line px-4">
        <Logo className="h-7 w-7" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-semibold tracking-tight text-fg">
            DeployeDeck
          </p>
          <p className="truncate text-[11px] text-dim">Deployment console</p>
        </div>
        {mobile ? (
          <button
            type="button"
            onClick={onCloseMobile}
            className="icon-btn h-7 w-7 border-transparent bg-transparent"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        ) : null}
      </div>

      <div className="mt-3 px-3">
        <div className="rounded-md border border-line bg-panel px-3 py-2.5">
          <div className="flex items-center gap-2">
            <Server className="h-3.5 w-3.5 shrink-0 text-dim" strokeWidth={1.75} />
            <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-fg">
              {stats?.hostname || "Connecting…"}
            </span>
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                connected ? "bg-[#22c55e]" : "bg-[#ef4444]"
              }`}
              title={connected ? "Realtime connected" : "Realtime offline"}
            />
          </div>
          <p className="mt-1 truncate font-mono text-[10.5px] text-dim tabular-nums">
            {stats
              ? `${stats.platform}/${stats.arch} · ${stats.cpuCount} vCPU`
              : "waiting for telemetry"}
          </p>
        </div>
      </div>

      <nav className="mt-5 flex-1 px-3" aria-label="Primary navigation">
        <p className="px-2 pb-2 text-[11px] font-medium text-dim">
          Workspace
        </p>
        <div className="space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const active = view === item.id;
            const Icon = item.icon;
            const badge =
              item.id === "history"
                ? activeBuilds
                : item.id === "containers"
                  ? stats?.runningContainers
                  : undefined;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onNavigate(item.id);
                  onCloseMobile();
                }}
                aria-current={active ? "page" : undefined}
                className={`group relative flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[12.5px] transition-colors duration-150 ${
                  active
                    ? "bg-raised font-medium text-fg"
                    : "text-muted hover:bg-raised/60 hover:text-fg"
                }`}
              >
                <Icon
                  className={`h-[15px] w-[15px] shrink-0 ${
                    active ? "text-fg" : "text-dim group-hover:text-muted"
                  }`}
                  strokeWidth={1.75}
                />
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {badge && badge > 0 ? (
                  <span
                    className={`font-mono text-[10.5px] tabular-nums ${
                      item.id === "history" ? "text-[#eab308]" : "text-dim"
                    }`}
                  >
                    {badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </nav>

      <div className="space-y-2 p-3">
        <div className="space-y-2 rounded-md border border-line bg-panel px-3 py-2.5">
          <p className="text-[11px] font-medium text-dim">
            System
          </p>
          <StatusLine
            label="Host Disk"
            value={
              stats?.diskUsage !== null && stats?.diskUsage !== undefined
                ? `${stats.diskUsage.toFixed(0)}% used`
                : "—"
            }
            tone={
              stats?.diskUsage !== null && stats?.diskUsage !== undefined && stats.diskUsage >= 85
                ? "warn"
                : "ok"
            }
          />
          <StatusLine
            label="Realtime"
            value={connected ? "Connected" : "Offline"}
            tone={connected ? "ok" : "warn"}
          />
          <StatusLine
            label="Docker"
            value={
              dockerReady
                ? stats?.docker.version
                  ? `v${stats.docker.version}`
                  : "Ready"
                : "Unavailable"
            }
            tone={dockerReady ? "ok" : "warn"}
          />
        </div>

        {user ? (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-line bg-panel/70 px-3 py-2">
            <div className="flex min-w-0 items-center gap-2">
              <User className="h-3.5 w-3.5 shrink-0 text-accent" />
              <div className="min-w-0">
                <p className="truncate font-mono text-[11px] font-medium text-fg">
                  {user.username}
                </p>
                <p className="text-[9.5px] uppercase tracking-wider text-dim">{user.role}</p>
              </div>
            </div>
            {onLogout ? (
              <button
                type="button"
                onClick={onLogout}
                className="icon-btn h-7 w-7 shrink-0 hover:border-danger/30 hover:text-danger"
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </aside>
  );
}

export default function Sidebar({
  view,
  onNavigate,
  stats,
  user,
  connected,
  mobileOpen,
  onCloseMobile,
  onLogout,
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
      {mobileOpen ? (
        <div className="fixed inset-0 z-[70] lg:hidden">
          <button
            type="button"
            aria-label="Close navigation"
            className="absolute inset-0 bg-black/80"
            onClick={onCloseMobile}
          />
          <div className="absolute inset-y-0 left-0">
            <SidebarContent
              view={view}
              onNavigate={onNavigate}
              stats={stats}
              user={user}
              connected={connected}
              onCloseMobile={onCloseMobile}
              onLogout={onLogout}
              mobile
            />
          </div>
        </div>
      ) : null}
    </>
  );
}

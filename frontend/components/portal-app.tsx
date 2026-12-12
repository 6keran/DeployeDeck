"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Command, Cpu, Database, Radio, Wifi } from "lucide-react";
import { api } from "@/lib/api";
import type { Deployment, ServerStats, ViewId } from "@/lib/types";
import Header from "./header";
import Sidebar from "./sidebar";
import LogViewerModal from "./log-viewer-modal";
import { SocketProvider, useSocket } from "./socket-provider";
import { ToastProvider } from "./toast-provider";
import DashboardView from "@/views/dashboard-view";
import ProjectsView from "@/views/projects-view";
import ContainersView from "@/views/containers-view";
import DeploymentsView from "@/views/deployments-view";
import SettingsView from "@/views/settings-view";
import { VIEW_META } from "@/lib/navigation";

function PortalShell() {
  const { socket, connected, connectionError } = useSocket();
  const [view, setView] = useState<ViewId>("dashboard");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [stats, setStats] = useState<ServerStats | null>(null);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [logDeployment, setLogDeployment] = useState<Deployment | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadStats = useCallback(async () => {
    try {
      const next = await api.getStats();
      if (!mountedRef.current) return;
      setStats(next);
      setStatsError(null);
    } catch (error) {
      if (!mountedRef.current) return;
      setStatsError(error instanceof Error ? error.message : "Could not read server telemetry.");
    }
  }, []);

  useEffect(() => {
    void loadStats();
    const interval = window.setInterval(() => void loadStats(), 4_000);
    return () => window.clearInterval(interval);
  }, [loadStats]);

  useEffect(() => {
    if (!socket) return;

    const onStats = (next: ServerStats) => {
      setStats(next);
      setStatsError(null);
    };

    socket.on("stats", onStats);
    return () => {
      socket.off("stats", onStats);
    };
  }, [socket]);

  const navigate = useCallback((next: ViewId) => {
    setView(next);
    setMobileOpen(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const openLogs = useCallback((deployment: Deployment) => {
    setLogDeployment(deployment);
  }, []);

  return (
    <div className="app-background min-h-screen">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[200] focus:rounded-lg focus:bg-emerald-500 focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-emerald-950"
      >
        Skip to content
      </a>

      <Sidebar
        view={view}
        onNavigate={navigate}
        stats={stats}
        connected={connected}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div className="flex min-h-screen flex-col md:pl-[264px]">
        <Header
          view={view}
          stats={stats}
          statsError={statsError}
          connected={connected}
          connectionError={connectionError}
          onMenuClick={() => setMobileOpen(true)}
          onRetryStats={() => void loadStats()}
        />

        <main id="main-content" className="relative flex-1 px-4 pb-10 pt-5 sm:px-6 sm:pt-6">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-64 grid-overlay opacity-40" aria-hidden="true" />

          <div className="relative mx-auto w-full max-w-[1500px]">
            <div className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-emerald-500/80">
                <Radio className="h-3 w-3" />
                {VIEW_META[view].eyebrow}
              </span>
              <span className="hidden h-1 w-1 rounded-full bg-zinc-700 sm:inline-block" />
              <p className="text-[11px] text-zinc-500">{VIEW_META[view].subtitle}</p>
            </div>

            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={view}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              >
                {view === "dashboard" ? (
                  <DashboardView stats={stats} onNavigate={navigate} onOpenLogs={openLogs} />
                ) : view === "projects" ? (
                  <ProjectsView onOpenLogs={openLogs} />
                ) : view === "containers" ? (
                  <ContainersView />
                ) : view === "history" ? (
                  <DeploymentsView onOpenLogs={openLogs} />
                ) : (
                  <SettingsView />
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>

        <footer className="mt-auto border-t border-white/[0.05] bg-black/20 px-4 py-3 sm:px-6">
          <div className="mx-auto flex w-full max-w-[1500px] flex-wrap items-center justify-between gap-2 text-[9px] uppercase tracking-[0.14em] text-zinc-700">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="inline-flex items-center gap-1.5">
                <span className={`h-1.5 w-1.5 rounded-full ${connected ? "bg-emerald-400" : "bg-rose-400"}`} />
                {connected ? "Realtime connected" : "Realtime offline"}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Cpu className="h-2.5 w-2.5" />
                {stats ? `${stats.cpuCount} vCPU · ${stats.platform}/${stats.arch}` : "telemetry pending"}
              </span>
              <span className="hidden items-center gap-1.5 sm:inline-flex">
                <Database className="h-2.5 w-2.5" />
                SQLite · Docker · Socket.io
              </span>
            </div>
            <div className="flex items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <Wifi className="h-2.5 w-2.5" />
                {stats?.docker.available ? "docker ready" : "docker offline"}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Command className="h-2.5 w-2.5" />
                DeployDeck v1.0
              </span>
              <span className="hidden font-mono normal-case tracking-normal text-zinc-600 lg:inline">
                self-hosted control plane
              </span>
            </div>
          </div>
        </footer>
      </div>

      <LogViewerModal deployment={logDeployment} onClose={() => setLogDeployment(null)} />
    </div>
  );
}

export default function PortalApp() {
  return (
    <SocketProvider>
      <ToastProvider>
        <PortalShell />
      </ToastProvider>
    </SocketProvider>
  );
}

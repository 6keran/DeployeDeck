"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ApiError, api } from "@/lib/api";
import type { AuthUser, Deployment, Project, ServerStats, ViewId } from "@/lib/types";
import { useAuth } from "./auth-provider";
import Header from "./header";
import LoginScreen from "./login-screen";
import Sidebar from "./sidebar";
import LogViewerModal from "./log-viewer-modal";
import { SocketProvider, useSocket } from "./socket-provider";
import { ToastProvider } from "./toast-provider";
import DashboardView from "@/views/dashboard-view";
import ProjectsView from "@/views/projects-view";
import ProjectDetailView from "@/views/project-detail-view";
import ContainersView from "@/views/containers-view";
import DeploymentsView from "@/views/deployments-view";
import SettingsView from "@/views/settings-view";

function PortalShell({
  user,
  initialView = "dashboard",
  onLogout,
  onAuthExpired,
}: {
  user: AuthUser;
  initialView?: ViewId;
  onLogout: () => void;
  onAuthExpired: () => void;
}) {
  const { socket, connected, connectionError } = useSocket();
  const [view, setView] = useState<ViewId>(initialView);
  const [selectedProject, setSelectedProject] = useState<Project | null>(null);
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
      if (error instanceof ApiError && error.status === 401) {
        onAuthExpired();
        return;
      }
      setStatsError(error instanceof Error ? error.message : "Could not read server telemetry.");
    }
  }, [onAuthExpired]);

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
    setSelectedProject(null);
    setMobileOpen(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const openLogs = useCallback((deployment: Deployment) => {
    setLogDeployment(deployment);
  }, []);

  const closeLogs = useCallback(() => {
    setLogDeployment(null);
  }, []);

  const selectProject = useCallback((project: Project) => {
    setView("projects");
    setSelectedProject(project);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const contentKey = selectedProject && view === "projects" ? `project-${selectedProject.id}` : view;

  return (
    <div className="min-h-screen bg-canvas text-fg">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[200] focus:rounded-md focus:bg-accent focus:px-3 focus:py-1.5 focus:text-[12px] focus:font-semibold focus:text-[#0d1403]"
      >
        Skip to content
      </a>

      <Sidebar
        view={view}
        onNavigate={navigate}
        stats={stats}
        user={user}
        connected={connected}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        onLogout={onLogout}
      />

      <div className="flex min-h-screen flex-col md:pl-[236px]">
        <Header
          view={view}
          projectName={view === "projects" ? selectedProject?.name ?? null : null}
          user={user}
          stats={stats}
          statsError={statsError}
          connected={connected}
          connectionError={connectionError}
          onMenuClick={() => setMobileOpen(true)}
          onRetryStats={() => void loadStats()}
          onLogout={onLogout}
        />

        <main id="main-content" className="flex-1 px-5 pb-16 pt-7 sm:px-8 lg:px-10">
          <div className="mx-auto w-full max-w-[1480px]">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={contentKey}
                initial={{ opacity: 0, y: 5 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -3 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              >
                {view === "dashboard" ? (
                  <DashboardView stats={stats} onNavigate={navigate} onOpenLogs={openLogs} />
                ) : view === "projects" && selectedProject ? (
                  <ProjectDetailView
                    initialProject={selectedProject}
                    onBack={() => setSelectedProject(null)}
                    onOpenLogs={openLogs}
                    onProjectUpdated={(updated) => setSelectedProject(updated)}
                    onProjectDeleted={() => setSelectedProject(null)}
                  />
                ) : view === "projects" ? (
                  <ProjectsView onOpenLogs={openLogs} onSelectProject={selectProject} />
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
      </div>

      <LogViewerModal deployment={logDeployment} onClose={closeLogs} />
    </div>
  );
}

export default function PortalApp({ initialView = "dashboard" }: { initialView?: ViewId }) {
  const { token, user, logout, clearSession } = useAuth();

  if (!token || !user) {
    return <LoginScreen />;
  }

  return (
    <SocketProvider>
      <ToastProvider>
        <PortalShell
          user={user}
          initialView={initialView}
          onLogout={() => void logout()}
          onAuthExpired={clearSession}
        />
      </ToastProvider>
    </SocketProvider>
  );
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Loader2, Trash2, X } from "lucide-react";
import { ApiError, api, resolveProjectLiveUrls } from "@/lib/api";
import type {
  AuthUser,
  Deployment,
  GitHubConnectionStatus,
  Project,
  ServerStats,
  SystemMetrics,
  ViewId,
} from "@/lib/types";
import { useAuth } from "./auth-provider";
import CommandPalette from "./command-palette";
import Header from "./header";
import LogViewerModal from "./log-viewer-modal";
import LoginScreen from "./login-screen";
import { Modal } from "./modal";
import ProjectSettingsModal from "./project-settings-modal";
import Sidebar from "./sidebar";
import { SocketProvider, useSocket } from "./socket-provider";
import { ToastProvider, useToast } from "./toast-provider";
import DashboardView from "@/views/dashboard-view";
import ProjectsView from "@/views/projects-view";
import ProjectDetailView from "@/views/project-detail-view";
import ContainersView from "@/views/containers-view";
import DeploymentsView from "@/views/deployments-view";
import SettingsView from "@/views/settings-view";

function PortalShell({
  user,
  initialView = "projects",
  onLogout,
  onAuthExpired,
}: {
  user: AuthUser;
  initialView?: ViewId;
  onLogout: () => void;
  onAuthExpired: () => void;
}) {
  const { socket, connected, connectionError } = useSocket();
  const { pushToast } = useToast();
  const prefersReducedMotion = useReducedMotion();

  const [view, setView] = useState<ViewId>(initialView);
  const [selectedProject, setSelectedProject] = useState<Project | null>(null);
  const [paletteSettingsProject, setPaletteSettingsProject] = useState<Project | null>(null);
  const [projectSearch, setProjectSearch] = useState("");
  const [mobileOpen, setMobileOpen] = useState(false);

  const [stats, setStats] = useState<ServerStats | null>(null);
  const [metrics, setMetrics] = useState<SystemMetrics | null>(null);
  const [githubStatus, setGithubStatus] = useState<GitHubConnectionStatus | null>(null);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [projectsSnapshot, setProjectsSnapshot] = useState<Project[]>([]);

  const [logDeployment, setLogDeployment] = useState<Deployment | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [pruneConfirmOpen, setPruneConfirmOpen] = useState(false);
  const [pruningDocker, setPruningDocker] = useState(false);

  const mountedRef = useRef(true);
  const notifiedDeploysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const loadStats = useCallback(async () => {
    try {
      const [nextStats, nextMetrics] = await Promise.all([
        api.getStats(),
        api.getSystemMetrics().catch(() => null),
      ]);
      if (!mountedRef.current) return;
      setStats(nextStats);
      if (nextMetrics) setMetrics(nextMetrics);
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

  const loadMetricsOnly = useCallback(async () => {
    try {
      const next = await api.getSystemMetrics();
      if (mountedRef.current) setMetrics(next);
    } catch {
      // Non-fatal fallback; stats poll covers errors.
    }
  }, []);

  const refreshProjectsList = useCallback(async () => {
    try {
      const [list, gh] = await Promise.all([
        api.getProjects(),
        api.getGitHubStatus().catch(() => null),
      ]);
      if (!mountedRef.current) return;
      setProjectsSnapshot(list);
      if (gh) setGithubStatus(gh);
    } catch {
      // Silent refresh for palette/header.
    }
  }, []);

  useEffect(() => {
    void loadStats();
    void refreshProjectsList();
    const statsInterval = window.setInterval(() => void loadStats(), 15_000);
    const metricsInterval = window.setInterval(() => void loadMetricsOnly(), 15_000);
    return () => {
      window.clearInterval(statsInterval);
      window.clearInterval(metricsInterval);
    };
  }, [loadStats, loadMetricsOnly, refreshProjectsList]);

  useEffect(() => {
    if (!socket) return;

    const onStats = (next: ServerStats) => {
      setStats(next);
      setStatsError(null);
    };

    const onDeploymentUpdate = (deployment: Deployment) => {
      if (deployment.status !== "success" && deployment.status !== "failed") return;
      const notifyKey = `${deployment.id}:${deployment.status}`;
      if (notifiedDeploysRef.current.has(notifyKey)) return;
      notifiedDeploysRef.current.add(notifyKey);

      if (deployment.status === "success") {
        const startedMs = deployment.startedAt ? Date.parse(deployment.startedAt) : NaN;
        const finishedMs = deployment.finishedAt ? Date.parse(deployment.finishedAt) : Date.now();
        const secs =
          Number.isFinite(startedMs) && Number.isFinite(finishedMs)
            ? Math.max(1, Math.round((finishedMs - startedMs) / 1000))
            : null;
        const matched = projectsSnapshot.find((p) => p.id === deployment.projectId);
        const { primaryUrl } = resolveProjectLiveUrls(
          matched?.publicUrl,
          deployment.hostPort ?? matched?.currentHostPort,
          matched?.customDomain,
        );
        pushToast({
          type: "success",
          title: secs
            ? `${deployment.projectName} live in ${secs}s`
            : `${deployment.projectName} live`,
          message: primaryUrl || `Deployment #${deployment.id} is serving traffic.`,
          action: primaryUrl ? { label: "Open URL", href: primaryUrl } : undefined,
        });
      } else {
        pushToast({
          type: "error",
          title: `Build failed · ${deployment.projectName}`,
          message: deployment.error || `Deployment #${deployment.id} exited with an error.`,
          action: {
            label: "View Logs",
            onClick: () => setLogDeployment(deployment),
          },
        });
      }

      void refreshProjectsList();
    };

    socket.on("stats", onStats);
    socket.on("deployment:update", onDeploymentUpdate);
    return () => {
      socket.off("stats", onStats);
      socket.off("deployment:update", onDeploymentUpdate);
    };
  }, [socket, projectsSnapshot, pushToast, refreshProjectsList]);

  const scrollToTop = useCallback(() => {
    const reduced =
      prefersReducedMotion ||
      (typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  }, [prefersReducedMotion]);

  const navigate = useCallback(
    (next: ViewId) => {
      setView(next);
      setSelectedProject(null);
      setMobileOpen(false);
      scrollToTop();
    },
    [scrollToTop],
  );

  const openLogs = useCallback((deployment: Deployment) => {
    setLogDeployment(deployment);
  }, []);

  const closeLogs = useCallback(() => {
    setLogDeployment(null);
  }, []);

  const selectProject = useCallback(
    (project: Project) => {
      setView("projects");
      setSelectedProject(project);
      scrollToTop();
    },
    [scrollToTop],
  );

  const handlePaletteDeploy = async (project: Project) => {
    try {
      const res = await api.deployProject(project.id);
      pushToast({
        type: "info",
        title: "Deployment Triggered",
        message: `${project.name} deployment #${res.deployment.id} queued.`,
      });
      setLogDeployment(res.deployment);
    } catch (err) {
      pushToast({
        type: "error",
        title: "Deployment could not start",
        message: err instanceof Error ? err.message : "Unexpected error.",
      });
    }
  };

  const handlePaletteOpenLogs = async (project: Project) => {
    try {
      const list = await api.getProjectDeployments(project.id, 1);
      if (list.length > 0) {
        setLogDeployment(list[0]);
      } else {
        pushToast({
          type: "info",
          title: "No deployments yet",
          message: `Deploy ${project.name} first to view build and runtime logs.`,
        });
      }
    } catch (err) {
      pushToast({
        type: "error",
        title: "Could not load logs",
        message: err instanceof Error ? err.message : "Unexpected error.",
      });
    }
  };

  const confirmPruneDocker = async () => {
    if (pruningDocker) return;
    setPruningDocker(true);
    try {
      const res = await api.pruneDockerSystem();
      pushToast({
        type: "success",
        title: "Docker pruned",
        message: `Reclaimed ${res.reclaimedSpace}.`,
      });
      setPruneConfirmOpen(false);
      await loadMetricsOnly();
    } catch (err) {
      pushToast({
        type: "error",
        title: "Docker prune failed",
        message: err instanceof Error ? err.message : "Unexpected error.",
      });
    } finally {
      setPruningDocker(false);
    }
  };

  const contentKey = selectedProject && view === "projects" ? `project-${selectedProject.id}` : view;

  return (
    <div className="min-h-screen bg-canvas text-fg">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[200] focus:rounded-md focus:bg-[#fafafa] focus:px-3 focus:py-1.5 focus:text-[12px] focus:font-semibold focus:text-[#09090b]"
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

      <div className="flex min-h-screen flex-col">
        <Header
          view={view}
          onNavigate={navigate}
          projectName={view === "projects" ? selectedProject?.name ?? null : null}
          searchQuery={projectSearch}
          onSearchChange={setProjectSearch}
          onOpenCommandPalette={() => {
            void refreshProjectsList();
            setPaletteOpen(true);
          }}
          onRequestPrune={() => setPruneConfirmOpen(true)}
          pruningDocker={pruningDocker}
          githubStatus={githubStatus}
          user={user}
          stats={stats}
          metrics={metrics}
          statsError={statsError}
          connected={connected}
          connectionError={connectionError}
          onMenuClick={() => setMobileOpen(true)}
          onRetryStats={() => void loadStats()}
          onLogout={onLogout}
        />

        <main id="main-content" className="flex-1 px-4 pb-20 pt-7 sm:px-6 lg:px-8">
          <div className="mx-auto w-full max-w-[1440px]">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={contentKey}
                initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
                animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
                exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -2 }}
                transition={{ duration: prefersReducedMotion ? 0 : 0.14, ease: [0.22, 1, 0.36, 1] }}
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
                  <ProjectsView
                    onOpenLogs={openLogs}
                    onSelectProject={selectProject}
                    searchQuery={projectSearch}
                    onSearchChange={setProjectSearch}
                  />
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

      <ProjectSettingsModal
        project={paletteSettingsProject}
        onClose={() => setPaletteSettingsProject(null)}
        onUpdated={(updated) => {
          setProjectsSnapshot((current) =>
            current.map((p) => (p.id === updated.id ? updated : p)),
          );
          if (selectedProject?.id === updated.id) setSelectedProject(updated);
          setPaletteSettingsProject(updated);
        }}
        onDeleted={(deletedId) => {
          setProjectsSnapshot((current) => current.filter((p) => p.id !== deletedId));
          if (selectedProject?.id === deletedId) setSelectedProject(null);
        }}
        onOpenFullDetails={selectProject}
      />

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        projects={projectsSnapshot}
        onNavigate={navigate}
        onSelectProject={selectProject}
        onDeployProject={(p) => void handlePaletteDeploy(p)}
        onOpenProjectLogs={(p) => void handlePaletteOpenLogs(p)}
        onOpenProjectSettings={setPaletteSettingsProject}
        onPruneDocker={() => setPruneConfirmOpen(true)}
      />

      <Modal
        open={pruneConfirmOpen}
        onClose={() => !pruningDocker && setPruneConfirmOpen(false)}
        labelledBy="prune-docker-title"
        className="max-w-[440px] overflow-hidden rounded-lg border border-line bg-panel shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
      >
        <div className="flex items-start justify-between gap-4 border-b border-line bg-chrome px-5 py-4">
          <div>
            <h2 id="prune-docker-title" className="text-[14px] font-semibold tracking-tight text-fg">
              Prune Unused Docker Data
            </h2>
            <p className="mt-1 text-[11.5px] text-dim">
              Runs <code className="font-mono text-muted">docker image prune -f</code> and{" "}
              <code className="font-mono text-muted">docker builder prune -f</code>. Active and
              tagged rollback images stay untouched.
            </p>
          </div>
          <button
            type="button"
            disabled={pruningDocker}
            onClick={() => setPruneConfirmOpen(false)}
            className="icon-btn h-7 w-7 shrink-0"
            aria-label="Close"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex flex-col-reverse gap-2 bg-chrome px-5 py-3.5 sm:flex-row sm:items-center sm:justify-end">
          <button
            type="button"
            disabled={pruningDocker}
            onClick={() => setPruneConfirmOpen(false)}
            className="btn-secondary"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={pruningDocker}
            onClick={() => void confirmPruneDocker()}
            className="btn-primary"
          >
            {pruningDocker ? (
              <>
                <Loader2 className="h-[15px] w-[15px] animate-spin" strokeWidth={1.75} />
                Pruning…
              </>
            ) : (
              <>
                <Trash2 className="h-[15px] w-[15px]" strokeWidth={1.75} />
                Prune Docker
              </>
            )}
          </button>
        </div>
      </Modal>
    </div>
  );
}

export default function PortalApp({ initialView = "projects" }: { initialView?: ViewId }) {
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

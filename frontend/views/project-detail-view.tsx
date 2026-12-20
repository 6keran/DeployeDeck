"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  Check,
  Copy,
  Cpu,
  ExternalLink,
  GitBranch,
  Globe,
  HardDrive,
  History,
  KeyRound,
  Layers,
  Loader2,
  MemoryStick,
  Network,
  Play,
  RefreshCw,
  Rocket,
  RotateCcw,
  RotateCw,
  Save,
  ScrollText,
  Settings,
  Square,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import { api, resolveProjectLiveUrls } from "@/lib/api";
import { durationBetween, formatShortDate, formatUptime, shortSha, timeAgo } from "@/lib/format";
import type { Deployment, Project, ProjectOverviewResponse } from "@/lib/types";
import EnvVarsEditor, {
  type EnvVarDraft,
  toEnvVarDrafts,
  toEnvVarPayloads,
  validateEnvVarDrafts,
} from "@/components/env-vars-editor";
import { Modal } from "@/components/modal";
import ProjectAnalyticsTab from "@/components/project-analytics-tab";
import ProjectRuntimeLogsTab from "@/components/project-runtime-logs-tab";
import ProjectSettingsTab from "@/components/project-settings-tab";
import StatusBadge from "@/components/status-badge";
import { useSocket } from "@/components/socket-provider";
import { useToast } from "@/components/toast-provider";

type ProjectTabId = "overview" | "deployments" | "logs" | "analytics" | "environment" | "settings";

const PROJECT_TABS: Array<{ id: ProjectTabId; label: string; icon: typeof Layers }> = [
  { id: "overview", label: "Overview", icon: Layers },
  { id: "deployments", label: "Deployments", icon: History },
  { id: "logs", label: "Logs", icon: Terminal },
  { id: "analytics", label: "Analytics", icon: Activity },
  { id: "environment", label: "Environment", icon: KeyRound },
  { id: "settings", label: "Settings", icon: Settings },
];

function computeUptimeSeconds(startedAt: string | null | undefined): number | null {
  if (!startedAt) return null;
  const ms = Date.now() - Date.parse(startedAt);
  if (!Number.isFinite(ms) || ms < 0) return null;
  return Math.floor(ms / 1000);
}

export default function ProjectDetailView({
  initialProject,
  initialTab = "overview",
  onBack,
  onOpenLogs,
  onProjectUpdated,
  onProjectDeleted,
}: {
  initialProject: Project;
  initialTab?: ProjectTabId;
  onBack: () => void;
  onOpenLogs: (deployment: Deployment) => void;
  onProjectUpdated: (project: Project) => void;
  onProjectDeleted: (projectId: number) => void;
}) {
  const { socket } = useSocket();
  const { pushToast } = useToast();

  const [tab, setTab] = useState<ProjectTabId>(initialTab);
  const [project, setProject] = useState<Project>(initialProject);
  const [overview, setOverview] = useState<ProjectOverviewResponse | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [deployments, setDeployments] = useState<Deployment[]>([]);
  const [deploymentsLoading, setDeploymentsLoading] = useState(true);
  const [noCache, setNoCache] = useState(false);

  const [deploying, setDeploying] = useState(false);
  const [containerBusy, setContainerBusy] = useState<"start" | "stop" | "restart" | null>(null);
  const [rollingBackId, setRollingBackId] = useState<number | null>(null);
  const [confirmDeleteDep, setConfirmDeleteDep] = useState<Deployment | null>(null);
  const [deletingDep, setDeletingDep] = useState(false);

  const [copiedUrl, setCopiedUrl] = useState(false);
  const [previewBlocked, setPreviewBlocked] = useState(false);
  const [previewTick, setPreviewTick] = useState(0);

  // Environment tab state
  const [envRows, setEnvRows] = useState<EnvVarDraft[]>([]);
  const [envLoaded, setEnvLoaded] = useState(false);
  const [envLoading, setEnvLoading] = useState(false);
  const [envSaving, setEnvSaving] = useState(false);
  const [envDirty, setEnvDirty] = useState(false);

  const loadOverview = useCallback(async () => {
    try {
      const res = await api.getProjectOverview(initialProject.id);
      setOverview(res);
      setProject(res.project);
      onProjectUpdated(res.project);
    } catch {
      // Keep last known project state if transient error occurs.
    } finally {
      setOverviewLoading(false);
    }
  }, [initialProject.id, onProjectUpdated]);

  const loadDeployments = useCallback(async () => {
    setDeploymentsLoading(true);
    try {
      const list = await api.getProjectDeployments(initialProject.id, 100);
      setDeployments(list);
    } catch (err) {
      pushToast({
        type: "error",
        title: "Could not load deployments",
        message: err instanceof Error ? err.message : "Unexpected error.",
      });
    } finally {
      setDeploymentsLoading(false);
    }
  }, [initialProject.id, pushToast]);

  const loadEnv = useCallback(async () => {
    setEnvLoading(true);
    try {
      const res = await api.getProjectEnv(initialProject.id);
      setEnvRows(toEnvVarDrafts(res.vars));
      setEnvLoaded(true);
      setEnvDirty(false);
    } catch (err) {
      pushToast({
        type: "error",
        title: "Could not load environment variables",
        message: err instanceof Error ? err.message : "Unexpected error.",
      });
    } finally {
      setEnvLoading(false);
    }
  }, [initialProject.id, pushToast]);

  useEffect(() => {
    void loadOverview();
    void loadDeployments();
  }, [loadOverview, loadDeployments]);

  useEffect(() => {
    if (tab !== "overview") return;
    const timer = window.setInterval(() => void loadOverview(), 5_000);
    return () => window.clearInterval(timer);
  }, [tab, loadOverview]);

  useEffect(() => {
    if (tab === "environment" && !envLoaded && !envLoading) {
      void loadEnv();
    }
  }, [tab, envLoaded, envLoading, loadEnv]);

  useEffect(() => {
    if (!socket) return;
    const onDepUpdate = (dep: Deployment) => {
      if (dep.projectId !== project.id) return;
      setDeployments((current) => {
        const exists = current.some((item) => item.id === dep.id);
        return exists
          ? current.map((item) => (item.id === dep.id ? dep : item))
          : [dep, ...current];
      });
      if (dep.status === "success" || dep.status === "failed") {
        void loadOverview();
      }
    };
    const onDepDeleted = (payload: { id: number; projectId: number }) => {
      if (payload.projectId !== project.id) return;
      setDeployments((current) => current.filter((item) => item.id !== payload.id));
      void loadOverview();
    };
    const onContainersChanged = () => {
      void loadOverview();
    };
    socket.on("deployment:update", onDepUpdate);
    socket.on("deployment:deleted", onDepDeleted);
    socket.on("containers:changed", onContainersChanged);
    return () => {
      socket.off("deployment:update", onDepUpdate);
      socket.off("deployment:deleted", onDepDeleted);
      socket.off("containers:changed", onContainersChanged);
    };
  }, [socket, project.id, loadOverview]);

  const activeDep = overview?.activeDeployment ?? null;
  const container = overview?.container ?? null;
  const stats = overview?.containerStats ?? null;
  const isContainerRunning = container?.state === "running";
  const hostPort = overview?.currentDeployment?.hostPort ?? project.currentHostPort ?? null;
  const resolvedUrls =
    isContainerRunning && hostPort
      ? resolveProjectLiveUrls(project.publicUrl, hostPort, project.customDomain)
      : { primaryUrl: null, fallbackUrl: null };
  const liveUrl = resolvedUrls.primaryUrl;
  const fallbackUrl = resolvedUrls.fallbackUrl;

  const derivedStatus = activeDep
    ? "building"
    : isContainerRunning
      ? "Ready"
      : project.currentDeploymentStatus === "failed"
        ? "failed"
        : container
          ? "stopped"
          : project.currentDeploymentStatus || "idle";

  const triggerRedeploy = async (override?: { commitSha?: string | null; commitMessage?: string | null }) => {
    if (deploying || activeDep) return;
    setDeploying(true);
    try {
      const res = await api.deployProject(project.id, {
        ...override,
        noCache,
      });
      pushToast({
        type: "info",
        title: "Deployment queued",
        message: `${project.name} #${res.deployment.id} started${noCache ? " (--no-cache)" : ""}.`,
      });
      setDeployments((current) => [res.deployment, ...current]);
      void loadOverview();
      onOpenLogs(res.deployment);
    } catch (err) {
      pushToast({
        type: "error",
        title: "Could not start deployment",
        message: err instanceof Error ? err.message : "Unexpected error.",
      });
    } finally {
      setDeploying(false);
    }
  };

  const runContainerAction = async (action: "start" | "stop" | "restart") => {
    setContainerBusy(action);
    try {
      const res = await api.projectContainerAction(project.id, action);
      pushToast({ type: "success", title: res.message });
      await loadOverview();
      setPreviewTick((t) => t + 1);
    } catch (err) {
      pushToast({
        type: "error",
        title: `Container ${action} failed`,
        message: err instanceof Error ? err.message : "Docker error.",
      });
    } finally {
      setContainerBusy(null);
    }
  };

  const handleRollback = async (dep: Deployment) => {
    if (rollingBackId) return;
    setRollingBackId(dep.id);
    try {
      const res = await api.rollbackDeployment(dep.id);
      pushToast({ type: "success", title: "Rollback complete", message: res.message });
      await Promise.all([loadOverview(), loadDeployments()]);
      setPreviewTick((t) => t + 1);
    } catch (err) {
      pushToast({
        type: "error",
        title: "Rollback failed",
        message: err instanceof Error ? err.message : "Unexpected error.",
      });
    } finally {
      setRollingBackId(null);
    }
  };

  const handleDeleteDeployment = async () => {
    if (!confirmDeleteDep) return;
    setDeletingDep(true);
    try {
      const res = await api.deleteDeployment(confirmDeleteDep.id);
      pushToast({ type: "success", title: "Deployment deleted", message: res.message });
      setDeployments((current) => current.filter((d) => d.id !== confirmDeleteDep.id));
      setConfirmDeleteDep(null);
      await loadOverview();
    } catch (err) {
      pushToast({
        type: "error",
        title: "Delete failed",
        message: err instanceof Error ? err.message : "Could not delete deployment.",
      });
    } finally {
      setDeletingDep(false);
    }
  };

  const saveEnv = async () => {
    const validationError = validateEnvVarDrafts(envRows);
    if (validationError) {
      pushToast({ type: "error", title: "Invalid variable", message: validationError });
      return;
    }
    setEnvSaving(true);
    const revealedByKey = new Map(
      envRows.filter((r) => r.key.trim()).map((r) => [r.key.trim(), r.revealed]),
    );
    try {
      const res = await api.saveProjectEnv(project.id, toEnvVarPayloads(envRows));
      setEnvRows(
        toEnvVarDrafts(res.vars).map((row) => ({
          ...row,
          revealed: revealedByKey.get(row.key) ?? false,
        })),
      );
      setEnvDirty(false);
      pushToast({
        type: "success",
        title: "Environment saved",
        message: `${res.vars.length} variable${res.vars.length === 1 ? "" : "s"} updated.`,
      });
    } catch (err) {
      pushToast({
        type: "error",
        title: "Save failed",
        message: err instanceof Error ? err.message : "Could not save variables.",
      });
    } finally {
      setEnvSaving(false);
    }
  };

  const uptimeSec = isContainerRunning ? computeUptimeSeconds(container?.startedAt) : null;
  const commitSha = overview?.currentDeployment?.commitSha ?? project.currentCommitSha ?? overview?.latestDeployment?.commitSha;
  const commitMessage =
    overview?.currentDeployment?.commitMessage ??
    project.currentCommitMessage ??
    overview?.latestDeployment?.commitMessage;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-line pb-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button type="button" onClick={onBack} className="btn-ghost h-7 px-2 text-[11.5px]">
            <ArrowLeft className="h-3.5 w-3.5" />
            All projects
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {(project.detectedFramework || project.framework) ? (
              <span className="chip">
                <span className="text-dim">Framework:</span>
                {project.detectedFramework || project.framework}
              </span>
            ) : null}
            <StatusBadge
              status={derivedStatus === "Ready" ? "success" : derivedStatus}
            />
          </div>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="truncate text-[22px] font-semibold tracking-[-0.025em] text-fg">
                {project.name}
              </h1>
              <a
                href={project.repoUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded border border-line bg-panel px-2 py-0.5 font-mono text-[10.5px] text-muted transition hover:text-fg"
              >
                {project.repoUrl.replace(/^https?:\/\/github\.com\//i, "")}
                <ExternalLink className="h-2.5 w-2.5" />
              </a>
            </div>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-[11.5px] text-dim">
              <span className="inline-flex items-center gap-1 font-mono text-muted">
                <GitBranch className="h-3 w-3" />
                {project.branch}
              </span>
              <span>·</span>
              <span className="font-mono">
                {hostPort ? `:${hostPort} → :${project.containerPort}` : `container :${project.containerPort}`}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void triggerRedeploy()}
              disabled={deploying || Boolean(activeDep)}
              className="btn-primary h-8 px-3 text-[11.5px]"
            >
              {deploying || activeDep ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Rocket className="h-3.5 w-3.5" />
              )}
              {activeDep ? "Building…" : "Redeploy"}
            </button>

            {container ? (
              <>
                <button
                  type="button"
                  onClick={() => void runContainerAction("restart")}
                  disabled={containerBusy !== null}
                  className="btn-secondary h-8 px-2.5 text-[11.5px]"
                >
                  {containerBusy === "restart" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RotateCw className="h-3.5 w-3.5" />
                  )}
                  Restart
                </button>
                <button
                  type="button"
                  onClick={() => void runContainerAction(isContainerRunning ? "stop" : "start")}
                  disabled={containerBusy !== null}
                  className="btn-secondary h-8 px-2.5 text-[11.5px]"
                >
                  {containerBusy === "stop" || containerBusy === "start" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : isContainerRunning ? (
                    <Square className="h-3.5 w-3.5 text-danger" />
                  ) : (
                    <Play className="h-3.5 w-3.5 text-accent" />
                  )}
                  {isContainerRunning ? "Stop" : "Start"}
                </button>
              </>
            ) : null}
          </div>
        </div>

        <nav
          role="tablist"
          aria-label="Project sections"
          className="flex flex-wrap items-center gap-1 pt-1"
        >
          {PROJECT_TABS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(item.id)}
                className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-[11.5px] font-medium transition ${
                  active
                    ? "border-line-strong bg-raised text-fg"
                    : "border-transparent text-muted hover:bg-white/[0.03] hover:text-fg"
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${active ? "text-accent" : "text-dim"}`} />
                {item.label}
              </button>
            );
          })}
        </nav>
      </div>

      {tab === "overview" ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
          <section className="panel overflow-hidden">
            <div className="panel-header">
              <div className="min-w-0">
                <h2 className="panel-title">Live Deployment Preview</h2>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                  <span className="truncate font-mono text-fg" title={liveUrl || ""}>
                    {liveUrl || "Container is not currently serving traffic"}
                  </span>
                  {fallbackUrl ? (
                    <a
                      href={fallbackUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-0.5 font-mono text-[10px] text-dim transition hover:text-fg"
                      title="Fallback direct IP:port URL"
                    >
                      (fallback: {fallbackUrl.replace(/^https?:\/\//, "")})
                      <ArrowUpRight className="h-2.5 w-2.5" />
                    </a>
                  ) : null}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {liveUrl ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(liveUrl);
                        setCopiedUrl(true);
                        window.setTimeout(() => setCopiedUrl(false), 1_600);
                      }}
                      className="btn-secondary h-7 px-2 text-[10.5px]"
                    >
                      {copiedUrl ? <Check className="h-3.5 w-3.5 text-accent" strokeWidth={1.5} /> : <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />}
                      {copiedUrl ? "Copied" : "Copy URL"}
                    </button>
                    <a
                      href={liveUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="btn-primary h-7 px-2.5 text-[10.5px]"
                    >
                      Visit Live Site
                      <ArrowUpRight className="h-3 w-3" />
                    </a>
                  </>
                ) : null}
              </div>
            </div>

            <div className="p-4">
              {liveUrl && !previewBlocked ? (
                <div className="space-y-2">
                  <div className="relative aspect-[16/10] w-full overflow-hidden rounded-md border border-line bg-[#060709]">
                    <iframe
                      key={`${liveUrl}-${previewTick}`}
                      src={liveUrl}
                      title={`${project.name} live preview`}
                      sandbox="allow-same-origin allow-scripts"
                      onError={() => setPreviewBlocked(true)}
                      className="pointer-events-none h-[200%] w-[200%] origin-top-left scale-50 select-none border-0 bg-white"
                    />
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-dim">
                    <span>Scaled non-interactive live preview</span>
                    <button
                      type="button"
                      onClick={() => setPreviewBlocked(true)}
                      className="text-muted underline hover:text-fg"
                    >
                      Blank or X-Frame-Options blocked?
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex aspect-[16/10] flex-col items-center justify-center rounded-md border border-dashed border-line bg-[#08090b] px-6 text-center">
                  <Globe className="h-6 w-6 text-dim" />
                  <p className="mt-2.5 text-[12px] font-medium text-fg">
                    {liveUrl ? "Preview blocked or unavailable in iframe" : "Deployment is stopped"}
                  </p>
                  <p className="mt-1 max-w-sm text-[11px] text-dim">
                    {liveUrl
                      ? "The target app may send X-Frame-Options / CSP frame-ancestors headers."
                      : "Start the container or trigger a deployment to inspect the live preview."}
                  </p>
                  {liveUrl ? (
                    <div className="mt-3 flex items-center gap-2">
                      <a href={liveUrl} target="_blank" rel="noreferrer" className="btn-primary h-7 px-3 text-[11px]">
                        Visit Live Site
                        <ArrowUpRight className="h-3 w-3" />
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          setPreviewBlocked(false);
                          setPreviewTick((t) => t + 1);
                        }}
                        className="btn-secondary h-7 px-2.5 text-[11px]"
                      >
                        Retry iframe
                      </button>
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          </section>

          <div className="space-y-5">
            <section className="panel overflow-hidden">
              <div className="panel-header">
                <h2 className="panel-title">Production Status</h2>
                <StatusBadge status={derivedStatus === "Ready" ? "success" : derivedStatus} />
              </div>
              <dl className="grid grid-cols-[120px_minmax(0,1fr)] gap-y-2.5 p-4 text-[11.5px]">
                <dt className="text-dim">Status</dt>
                <dd className="font-mono text-fg">
                  {activeDep ? "Building" : isContainerRunning ? "Ready (Live)" : container ? "Stopped" : "Not deployed"}
                </dd>
                <dt className="text-dim">Branch</dt>
                <dd className="font-mono text-muted">{project.branch}</dd>
                <dt className="text-dim">Latest commit</dt>
                <dd className="truncate font-mono text-muted" title={commitMessage || ""}>
                  {shortSha(commitSha)} {commitMessage ? `— ${commitMessage}` : ""}
                </dd>
                <dt className="text-dim">Live URL</dt>
                <dd className="min-w-0 font-mono">
                  {liveUrl ? (
                    <span className="flex flex-wrap items-center gap-2">
                      <a
                        href={liveUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="truncate text-accent hover:underline"
                      >
                        {liveUrl}
                      </a>
                      {fallbackUrl ? (
                        <a
                          href={fallbackUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[10.5px] text-dim hover:text-fg"
                        >
                          ({fallbackUrl.replace(/^https?:\/\//, "")})
                        </a>
                      ) : null}
                    </span>
                  ) : (
                    <span className="text-dim">{project.publicUrl || "—"}</span>
                  )}
                </dd>
                <dt className="text-dim">Host port</dt>
                <dd className="font-mono text-fg">{hostPort ?? "—"}</dd>
                <dt className="text-dim">Container port</dt>
                <dd className="font-mono text-muted">{project.containerPort}</dd>
                <dt className="text-dim">Uptime</dt>
                <dd className="font-mono text-muted">
                  {uptimeSec !== null ? formatUptime(uptimeSec) : "—"}
                </dd>
                <dt className="text-dim">Framework</dt>
                <dd className="font-mono text-muted">
                  {project.detectedFramework || project.framework || "Dockerfile"}
                </dd>
              </dl>
            </section>

            <section className="panel overflow-hidden">
              <div className="panel-header">
                <div>
                  <h2 className="panel-title">Live Container Resource Stats</h2>
                  <p className="panel-caption mt-0.5">
                    {overviewLoading
                      ? "Querying docker stats..."
                      : stats
                        ? "Live snapshot via docker stats"
                        : "Available while container is running"}
                  </p>
                </div>
                <Cpu className="h-4 w-4 text-dim" />
              </div>
              <div className="grid grid-cols-2 gap-px bg-line">
                <div className="bg-panel p-3.5">
                  <span className="inline-flex items-center gap-1 text-[10.5px] text-dim">
                    <Cpu className="h-3 w-3" />
                    CPU %
                  </span>
                  <p className="mt-1.5 font-mono text-[17px] font-medium text-fg tabular-nums">
                    {stats?.cpuPerc ?? "--"}
                  </p>
                </div>
                <div className="bg-panel p-3.5">
                  <span className="inline-flex items-center gap-1 text-[10.5px] text-dim">
                    <MemoryStick className="h-3 w-3" />
                    Memory
                  </span>
                  <p className="mt-1.5 truncate font-mono text-[14px] font-medium text-fg tabular-nums" title={stats?.memUsage || ""}>
                    {stats?.memUsage ?? "--"}
                  </p>
                  <p className="mt-0.5 font-mono text-[10px] text-dim">{stats?.memPerc ?? ""}</p>
                </div>
                <div className="bg-panel p-3.5">
                  <span className="inline-flex items-center gap-1 text-[10.5px] text-dim">
                    <Network className="h-3 w-3" />
                    Network I/O
                  </span>
                  <p className="mt-1.5 truncate font-mono text-[13px] font-medium text-muted tabular-nums">
                    {stats?.netIo ?? "--"}
                  </p>
                </div>
                <div className="bg-panel p-3.5">
                  <span className="inline-flex items-center gap-1 text-[10.5px] text-dim">
                    <HardDrive className="h-3 w-3" />
                    PIDs / Block I/O
                  </span>
                  <p className="mt-1.5 truncate font-mono text-[13px] font-medium text-muted tabular-nums">
                    {stats ? `${stats.pids} pids · ${stats.blockIo}` : "--"}
                  </p>
                </div>
              </div>
            </section>
          </div>
        </div>
      ) : tab === "deployments" ? (
        <section className="panel overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
            <div className="flex items-center gap-2">
              <h2 className="panel-title">Project Deployments</h2>
              <span className="chip">{deployments.length}</span>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-muted">
                <input
                  type="checkbox"
                  checked={noCache}
                  onChange={(e) => setNoCache(e.target.checked)}
                  className="accent-accent"
                />
                Clear Docker build cache (--no-cache)
              </label>

              <button
                type="button"
                onClick={() => void loadDeployments()}
                disabled={deploymentsLoading}
                className="btn-secondary h-7 px-2.5 text-[11px]"
              >
                <RefreshCw className={`h-3 w-3 ${deploymentsLoading ? "animate-spin" : ""}`} />
                Refresh
              </button>

              <button
                type="button"
                onClick={() => void triggerRedeploy()}
                disabled={deploying || Boolean(activeDep)}
                className="btn-primary h-7 px-2.5 text-[11px]"
              >
                <Rocket className="h-3 w-3" />
                Redeploy
              </button>
            </div>
          </div>

          {deploymentsLoading && deployments.length === 0 ? (
            <div className="space-y-2 p-4">
              <div className="skeleton h-12 w-full" />
              <div className="skeleton h-12 w-full" />
            </div>
          ) : deployments.length === 0 ? (
            <div className="p-8 text-center text-[12px] text-dim">
              No deployments yet for {project.name}.
            </div>
          ) : (
            <div className="divide-y divide-line/70">
              {deployments.map((dep) => {
                const isCurrent = project.currentDeploymentId === dep.id;
                const canRollback = dep.status === "success" && !isCurrent;
                const isRunningDep = dep.status === "running" || dep.status === "queued";
                return (
                  <div
                    key={dep.id}
                    className="flex flex-col gap-3 px-4 py-3.5 transition hover:bg-white/[0.018] lg:flex-row lg:items-center lg:justify-between"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11.5px] font-medium text-fg">
                          #{dep.id}
                        </span>
                        <StatusBadge status={dep.status} />
                        {isCurrent ? (
                          <span className="rounded border border-accent/25 bg-accent/[0.08] px-1.5 py-0.5 text-[9.5px] font-medium text-accent">
                            Production
                          </span>
                        ) : null}
                        <span className="font-mono text-[10.5px] text-dim">{dep.branch}</span>
                        <span className="font-mono text-[10.5px] text-muted">
                          {shortSha(dep.commitSha)}
                        </span>
                        <span className="truncate text-[11.5px] text-muted">
                          {dep.commitMessage || "Manual deployment"}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 font-mono text-[10px] text-dim">
                        <span>Duration: {durationBetween(dep.startedAt, dep.finishedAt)}</span>
                        <span>·</span>
                        <span title={formatShortDate(dep.createdAt)}>{timeAgo(dep.createdAt)}</span>
                        {dep.hostPort ? (
                          <>
                            <span>·</span>
                            <span>port :{dep.hostPort}</span>
                          </>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenLogs(dep)}
                        className="btn-secondary h-7 px-2.5 text-[11px]"
                      >
                        <ScrollText className="h-3 w-3" />
                        Inspect Logs
                      </button>

                      {canRollback ? (
                        <button
                          type="button"
                          onClick={() => void handleRollback(dep)}
                          disabled={Boolean(rollingBackId)}
                          className="btn-secondary h-7 px-2.5 text-[11px]"
                        >
                          {rollingBackId === dep.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <RotateCcw className="h-3 w-3" />
                          )}
                          Promote / Rollback
                        </button>
                      ) : null}

                      <button
                        type="button"
                        onClick={() =>
                          void triggerRedeploy({
                            commitSha: dep.commitSha,
                            commitMessage: dep.commitMessage,
                          })
                        }
                        disabled={deploying || Boolean(activeDep)}
                        className="btn-ghost h-7 px-2 text-[11px]"
                      >
                        <RotateCw className="h-3 w-3" />
                        Redeploy
                      </button>

                      <button
                        type="button"
                        onClick={() => setConfirmDeleteDep(dep)}
                        disabled={isRunningDep}
                        className="icon-btn h-7 w-7 hover:border-danger/30 hover:text-danger disabled:opacity-40"
                        title="Delete deployment"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : tab === "logs" ? (
        <ProjectRuntimeLogsTab projectId={project.id} />
      ) : tab === "analytics" ? (
        <ProjectAnalyticsTab project={project} />
      ) : tab === "environment" ? (
        <section className="panel space-y-4 p-4">
          {envLoading && !envLoaded ? (
            <div className="space-y-2">
              <div className="skeleton h-6 w-48" />
              <div className="skeleton h-10 w-full" />
            </div>
          ) : (
            <>
              <EnvVarsEditor
                rows={envRows}
                onChange={(next) => {
                  setEnvRows(next);
                  setEnvDirty(true);
                }}
                disabled={envSaving}
              />
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                <span className="text-[11px] text-dim">
                  {envDirty
                    ? "Unsaved changes — redeploy after saving to apply to containers."
                    : "Synced with database and runtime env file."}
                </span>
                <button
                  type="button"
                  onClick={() => void saveEnv()}
                  disabled={envSaving || (!envDirty && envLoaded)}
                  className="btn-primary h-8 px-3.5 text-[11.5px]"
                >
                  {envSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                  {envSaving ? "Saving…" : "Save variables"}
                </button>
              </div>
            </>
          )}
        </section>
      ) : (
        <ProjectSettingsTab
          project={project}
          onUpdated={(updated) => {
            setProject(updated);
            onProjectUpdated(updated);
          }}
          onDeleted={onProjectDeleted}
        />
      )}

      <Modal
        open={confirmDeleteDep !== null}
        onClose={() => setConfirmDeleteDep(null)}
        labelledBy="delete-deployment-title"
        className="max-w-[460px] overflow-hidden rounded-xl border border-danger/30 bg-[#0c0d10] shadow-[0_30px_100px_rgba(0,0,0,0.75)]"
      >
        {confirmDeleteDep ? (
          <div className="space-y-4 p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-danger/30 bg-danger/10 text-danger">
                  <AlertTriangle className="h-4 w-4" />
                </span>
                <div>
                  <h2 id="delete-deployment-title" className="text-[14px] font-medium text-fg">
                    Delete deployment #{confirmDeleteDep.id}?
                  </h2>
                  <p className="mt-1 text-[11.5px] leading-5 text-muted">
                    Removes the stored log file, unused Docker image tag, and SQLite record.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setConfirmDeleteDep(null)}
                className="icon-btn h-7 w-7"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {project.currentDeploymentId === confirmDeleteDep.id ? (
              <div className="rounded-md border border-warn/30 bg-warn/[0.08] px-3 py-2 text-[11.5px] text-warn">
                Warning: this is currently the active live deployment. Deleting it will stop and remove the running container.
              </div>
            ) : null}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteDep(null)}
                className="btn-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteDeployment()}
                disabled={deletingDep}
                className="btn-danger"
              >
                {deletingDep ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
                {deletingDep ? "Deleting…" : "Delete deployment"}
              </button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

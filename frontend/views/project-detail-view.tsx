"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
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
  Webhook,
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
import ProjectBuildLogsPanel from "@/components/project-build-logs-panel";
import ProjectDomainsTab from "@/components/project-domains-tab";
import ProjectRuntimeLogsTab from "@/components/project-runtime-logs-tab";
import ProjectSettingsTab from "@/components/project-settings-tab";
import ProjectWebhooksTab from "@/components/project-webhooks-tab";
import StatusBadge from "@/components/status-badge";
import { useSocket } from "@/components/socket-provider";
import { useToast } from "@/components/toast-provider";

type ProjectTabId =
  | "overview"
  | "deployments"
  | "domains"
  | "environment"
  | "webhooks"
  | "settings";

const PROJECT_TABS: Array<{ id: ProjectTabId; label: string; icon: typeof Layers }> = [
  { id: "overview", label: "Overview", icon: Layers },
  { id: "deployments", label: "Deployments & Logs", icon: Terminal },
  { id: "domains", label: "Domains", icon: Globe },
  { id: "environment", label: "Environment Variables", icon: KeyRound },
  { id: "webhooks", label: "Webhooks & Auto-Deploy", icon: Webhook },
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
  const [selectedLogDeploymentId, setSelectedLogDeploymentId] = useState<number | null>(null);
  const [logMode, setLogMode] = useState<"build" | "runtime">("build");
  const [noCache, setNoCache] = useState(false);

  const [deploying, setDeploying] = useState(false);
  const [containerBusy, setContainerBusy] = useState<"start" | "stop" | "restart" | null>(null);
  const [rollingBackId, setRollingBackId] = useState<number | null>(null);
  const [confirmDeleteDep, setConfirmDeleteDep] = useState<Deployment | null>(null);
  const [deletingDep, setDeletingDep] = useState(false);

  const [copiedUrl, setCopiedUrl] = useState(false);
  const [previewBlocked, setPreviewBlocked] = useState(false);
  const [previewTick, setPreviewTick] = useState(0);
  const [analyticsExpanded, setAnalyticsExpanded] = useState(false);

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
      setSelectedLogDeploymentId((prev) => prev ?? list[0]?.id ?? null);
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
      ? "live"
      : project.currentDeploymentStatus === "failed"
        ? "failed"
        : container
          ? "stopped"
          : project.currentDeploymentStatus || "idle";

  const selectedLogDeployment =
    deployments.find((d) => d.id === selectedLogDeploymentId) ??
    activeDep ??
    overview?.latestDeployment ??
    deployments[0] ??
    null;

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
        title: "Deployment started",
        message: `${project.name} #${res.deployment.id} queued${noCache ? " (--no-cache)" : ""}.`,
      });
      setDeployments((current) => [res.deployment, ...current]);
      setSelectedLogDeploymentId(res.deployment.id);
      setLogMode("build");
      setTab("deployments");
      void loadOverview();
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
      const res = await api.rollbackProjectDeployment(project.id, dep.id);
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
  const commitSha =
    overview?.currentDeployment?.commitSha ??
    project.currentCommitSha ??
    overview?.latestDeployment?.commitSha;
  const commitMessage =
    overview?.currentDeployment?.commitMessage ??
    project.currentCommitMessage ??
    overview?.latestDeployment?.commitMessage;

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button type="button" onClick={onBack} className="btn-ghost h-8 px-2 text-[12px]">
            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
            Back to Projects
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {(project.detectedFramework || project.framework) ? (
              <span className="chip">
                <span className="text-dim">Stack:</span>
                {project.detectedFramework || project.framework}
              </span>
            ) : null}
            <StatusBadge status={derivedStatus} />
          </div>
        </div>

        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="truncate text-[22px] font-semibold tracking-tight text-fg">
                {project.name}
              </h1>
              <a
                href={project.repoUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-md border border-line bg-panel px-2.5 py-1 font-mono text-[11px] text-muted transition-colors duration-150 hover:border-line-strong hover:text-fg"
              >
                {project.repoUrl.replace(/^https?:\/\/github\.com\//i, "")}
                <ExternalLink className="h-3 w-3 text-dim" strokeWidth={1.75} />
              </a>
            </div>
            <p className="mt-1.5 flex flex-wrap items-center gap-2 font-mono text-[11.5px] text-dim">
              <span className="inline-flex items-center gap-1 text-muted">
                <GitBranch className="h-3.5 w-3.5 text-dim" strokeWidth={1.75} />
                {project.branch}
              </span>
              <span>·</span>
              <span className="tabular-nums">
                {hostPort ? `:${hostPort} → :${project.containerPort}` : `port :${project.containerPort}`}
              </span>
              {liveUrl ? (
                <>
                  <span>·</span>
                  <a
                    href={liveUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-muted underline-offset-2 transition-colors duration-150 hover:text-fg hover:underline"
                  >
                    {liveUrl.replace(/^https?:\/\//, "")}
                  </a>
                </>
              ) : null}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void triggerRedeploy()}
              disabled={deploying || Boolean(activeDep)}
              className="btn-primary h-8 px-3.5 text-[12px]"
            >
              {deploying || activeDep ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
              ) : (
                <Rocket className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
              {activeDep ? "Building…" : "Deploy"}
            </button>

            <button
              type="button"
              onClick={() => {
                setTab("deployments");
                if (selectedLogDeployment) {
                  setSelectedLogDeploymentId(selectedLogDeployment.id);
                }
              }}
              className="btn-secondary h-8 px-3 text-[12px]"
            >
              <ScrollText className="h-3.5 w-3.5 text-muted" strokeWidth={1.75} />
              Live Logs
            </button>

            {container ? (
              <>
                <button
                  type="button"
                  onClick={() => void runContainerAction("restart")}
                  disabled={containerBusy !== null}
                  className="btn-secondary h-8 px-2.5 text-[12px]"
                >
                  {containerBusy === "restart" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                  ) : (
                    <RotateCw className="h-3.5 w-3.5 text-muted" strokeWidth={1.75} />
                  )}
                  Restart
                </button>
                <button
                  type="button"
                  onClick={() => void runContainerAction(isContainerRunning ? "stop" : "start")}
                  disabled={containerBusy !== null}
                  className="btn-secondary h-8 px-2.5 text-[12px]"
                >
                  {containerBusy === "stop" || containerBusy === "start" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                  ) : isContainerRunning ? (
                    <Square className="h-3.5 w-3.5 text-[#ef4444]" strokeWidth={1.75} />
                  ) : (
                    <Play className="h-3.5 w-3.5 text-[#22c55e]" strokeWidth={1.75} />
                  )}
                  {isContainerRunning ? "Stop" : "Start"}
                </button>
              </>
            ) : null}
          </div>
        </div>

        <nav
          role="tablist"
          aria-label="Project workspace tabs"
          className="flex flex-wrap items-center gap-6 border-b border-line"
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
                className={`relative -mb-px inline-flex h-10 items-center gap-1.5 border-b-2 text-[12.5px] font-medium transition-colors duration-150 ${
                  active
                    ? "border-[#fafafa] text-fg"
                    : "border-transparent text-muted hover:text-fg"
                }`}
              >
                <Icon className="h-[15px] w-[15px]" strokeWidth={1.75} />
                {item.label}
              </button>
            );
          })}
        </nav>
      </div>

      {tab === "overview" ? (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
            <section className="panel overflow-hidden">
              <div className="panel-header">
                <div>
                  <h2 className="panel-title">Live Deployment &amp; Preview</h2>
                  <p className="panel-caption mt-0.5">
                    {liveUrl ? "Serving traffic via Caddy HTTPS proxy." : "No active live container."}
                  </p>
                </div>
                {liveUrl ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(liveUrl);
                        setCopiedUrl(true);
                        pushToast({ type: "success", title: "Copied", message: liveUrl });
                        window.setTimeout(() => setCopiedUrl(false), 1_600);
                      }}
                      className="btn-secondary h-7 px-2.5 text-[11px]"
                    >
                      {copiedUrl ? (
                        <Check className="h-3 w-3 text-[#22c55e]" strokeWidth={1.75} />
                      ) : (
                        <Copy className="h-3 w-3" strokeWidth={1.75} />
                      )}
                      {copiedUrl ? "Copied" : "Copy URL"}
                    </button>
                    <a
                      href={liveUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="btn-primary h-7 px-2.5 text-[11px]"
                    >
                      Visit Site
                      <ArrowUpRight className="h-3 w-3" strokeWidth={1.75} />
                    </a>
                  </div>
                ) : null}
              </div>

              <div className="p-4">
                {liveUrl && !previewBlocked ? (
                  <div className="space-y-2">
                    <div className="relative aspect-[16/10] w-full overflow-hidden rounded-md border border-line bg-[#050507]">
                      <iframe
                        key={`${liveUrl}-${previewTick}`}
                        src={liveUrl}
                        title={`${project.name} live preview`}
                        sandbox="allow-same-origin allow-scripts"
                        onError={() => setPreviewBlocked(true)}
                        className="pointer-events-none h-[200%] w-[200%] origin-top-left scale-50 select-none border-0 bg-white"
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-dim">
                      <span>Non-interactive viewport snapshot</span>
                      <button
                        type="button"
                        onClick={() => setPreviewBlocked(true)}
                        className="text-muted underline transition-colors duration-150 hover:text-fg"
                      >
                        Hide iframe
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex aspect-[16/10] flex-col items-center justify-center rounded-md border border-dashed border-line bg-canvas px-6 text-center">
                    <Globe className="h-6 w-6 text-dim" strokeWidth={1.75} />
                    <p className="mt-2.5 text-[12.5px] font-medium text-fg">
                      {liveUrl ? "Preview hidden or blocked by site headers" : "Container is not running"}
                    </p>
                    <p className="mt-1 max-w-sm text-[11.5px] text-dim">
                      {liveUrl
                        ? "Some sites send X-Frame-Options or CSP headers that prevent embedding."
                        : "Deploy or start this container to preview the live application."}
                    </p>
                    {liveUrl ? (
                      <div className="mt-3 flex items-center gap-2">
                        <a
                          href={liveUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="btn-primary h-7 px-3 text-[11px]"
                        >
                          Visit Site
                          <ArrowUpRight className="h-3 w-3" strokeWidth={1.75} />
                        </a>
                        <button
                          type="button"
                          onClick={() => {
                            setPreviewBlocked(false);
                            setPreviewTick((t) => t + 1);
                          }}
                          className="btn-secondary h-7 px-2.5 text-[11px]"
                        >
                          Show iframe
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
                  <div>
                    <h2 className="panel-title">Production Status</h2>
                    <p className="panel-caption mt-0.5">Active runtime metadata and domain routing.</p>
                  </div>
                  <StatusBadge status={derivedStatus} />
                </div>
                <dl className="grid grid-cols-[120px_minmax(0,1fr)] gap-y-2.5 p-4 text-[12px]">
                  <dt className="text-dim">Status</dt>
                  <dd className="font-mono text-fg">
                    {activeDep
                      ? "Building"
                      : isContainerRunning
                        ? "Live"
                        : container
                          ? "Stopped"
                          : "Not deployed"}
                  </dd>
                  <dt className="text-dim">Branch</dt>
                  <dd className="font-mono text-muted">{project.branch}</dd>
                  <dt className="text-dim">Commit</dt>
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
                          className="truncate text-fg underline-offset-2 hover:underline"
                        >
                          {liveUrl.replace(/^https?:\/\//, "")}
                        </a>
                        {fallbackUrl ? (
                          <a
                            href={fallbackUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[11px] text-dim hover:text-fg"
                          >
                            ({fallbackUrl.replace(/^https?:\/\//, "")})
                          </a>
                        ) : null}
                      </span>
                    ) : (
                      <span className="text-dim">{project.publicUrl || "Pending deploy"}</span>
                    )}
                  </dd>
                  <dt className="text-dim">Port Mapping</dt>
                  <dd className="font-mono tabular-nums text-muted">
                    {hostPort ? `${hostPort} → ${project.containerPort}` : `Container ${project.containerPort}`}
                  </dd>
                  <dt className="text-dim">Uptime</dt>
                  <dd className="font-mono tabular-nums text-muted">
                    {uptimeSec !== null ? formatUptime(uptimeSec) : "—"}
                  </dd>
                  <dt className="text-dim">Quick Actions</dt>
                  <dd className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setTab("deployments")}
                      className="text-[11.5px] font-medium text-fg underline underline-offset-2 hover:text-muted"
                    >
                      Open Build Logs →
                    </button>
                    <button
                      type="button"
                      onClick={() => setTab("domains")}
                      className="text-[11.5px] font-medium text-muted underline underline-offset-2 hover:text-fg"
                    >
                      Manage Domains
                    </button>
                  </dd>
                </dl>
              </section>

              <section className="panel overflow-hidden">
                <div className="panel-header">
                  <div>
                    <h2 className="panel-title">Container Resource Telemetry</h2>
                    <p className="panel-caption mt-0.5">
                      {overviewLoading
                        ? "Querying docker stats..."
                        : stats
                          ? "Live metrics sampled from running container."
                          : "Available while container is live."}
                    </p>
                  </div>
                  <Cpu className="h-4 w-4 text-dim" strokeWidth={1.75} />
                </div>
                <div className="grid grid-cols-2 gap-px bg-line">
                  <div className="bg-panel p-3.5">
                    <span className="inline-flex items-center gap-1 text-[11px] text-dim">
                      <Cpu className="h-3 w-3" strokeWidth={1.75} />
                      CPU %
                    </span>
                    <p className="mt-1.5 font-mono text-[17px] font-medium tabular-nums text-fg">
                      {stats?.cpuPerc ?? "--"}
                    </p>
                  </div>
                  <div className="bg-panel p-3.5">
                    <span className="inline-flex items-center gap-1 text-[11px] text-dim">
                      <MemoryStick className="h-3 w-3" strokeWidth={1.75} />
                      Memory
                    </span>
                    <p
                      className="mt-1.5 truncate font-mono text-[14px] font-medium tabular-nums text-fg"
                      title={stats?.memUsage || ""}
                    >
                      {stats?.memUsage ?? "--"}
                    </p>
                    <p className="mt-0.5 font-mono text-[10.5px] text-dim">{stats?.memPerc ?? ""}</p>
                  </div>
                  <div className="bg-panel p-3.5">
                    <span className="inline-flex items-center gap-1 text-[11px] text-dim">
                      <Network className="h-3 w-3" strokeWidth={1.75} />
                      Network I/O
                    </span>
                    <p className="mt-1.5 truncate font-mono text-[13px] font-medium tabular-nums text-muted">
                      {stats?.netIo ?? "--"}
                    </p>
                  </div>
                  <div className="bg-panel p-3.5">
                    <span className="inline-flex items-center gap-1 text-[11px] text-dim">
                      <HardDrive className="h-3 w-3" strokeWidth={1.75} />
                      PIDs / Block I/O
                    </span>
                    <p className="mt-1.5 truncate font-mono text-[13px] font-medium tabular-nums text-muted">
                      {stats ? `${stats.pids} pids · ${stats.blockIo}` : "--"}
                    </p>
                  </div>
                </div>
              </section>
            </div>
          </div>

          <section className="panel overflow-hidden">
            <button
              type="button"
              onClick={() => setAnalyticsExpanded((prev) => !prev)}
              aria-expanded={analyticsExpanded}
              className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left transition-colors duration-150 hover:bg-raised/40"
            >
              <div className="flex items-center gap-2.5">
                <Activity className="h-4 w-4 text-dim" strokeWidth={1.75} />
                <div>
                  <h2 className="panel-title">Web Analytics &amp; Traffic Beacon</h2>
                  <p className="panel-caption mt-0.5">
                    Inspect visitor metrics, proxy requests, and the embeddable analytics snippet.
                  </p>
                </div>
              </div>
              {analyticsExpanded ? (
                <ChevronDown className="h-4 w-4 text-dim" strokeWidth={1.75} />
              ) : (
                <ChevronRight className="h-4 w-4 text-dim" strokeWidth={1.75} />
              )}
            </button>
            {analyticsExpanded ? (
              <div className="border-t border-line p-5">
                <ProjectAnalyticsTab project={project} />
              </div>
            ) : null}
          </section>
        </div>
      ) : tab === "deployments" ? (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-md border border-line bg-chrome p-0.5">
              <button
                type="button"
                onClick={() => setLogMode("build")}
                className={`inline-flex h-8 items-center gap-1.5 rounded px-3 text-[12px] font-medium transition-colors duration-150 ${
                  logMode === "build" ? "bg-raised text-fg" : "text-muted hover:text-fg"
                }`}
              >
                <ScrollText className="h-3.5 w-3.5" strokeWidth={1.75} />
                Build Logs
              </button>
              <button
                type="button"
                onClick={() => setLogMode("runtime")}
                className={`inline-flex h-8 items-center gap-1.5 rounded px-3 text-[12px] font-medium transition-colors duration-150 ${
                  logMode === "runtime" ? "bg-raised text-fg" : "text-muted hover:text-fg"
                }`}
              >
                <Terminal className="h-3.5 w-3.5" strokeWidth={1.75} />
                Live Runtime Logs
              </button>
            </div>

            {selectedLogDeployment && logMode === "build" ? (
              <button
                type="button"
                onClick={() => onOpenLogs(selectedLogDeployment)}
                className="btn-secondary h-8 px-3 text-[11.5px]"
              >
                Pop Out Drawer
              </button>
            ) : null}
          </div>

          {logMode === "build" ? (
            <ProjectBuildLogsPanel deployment={selectedLogDeployment} />
          ) : (
            <ProjectRuntimeLogsTab projectId={project.id} />
          )}

          <section className="panel overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-chrome px-5 py-3.5">
              <div>
                <div className="flex items-center gap-2">
                  <History className="h-4 w-4 text-dim" strokeWidth={1.75} />
                  <h2 className="panel-title">Deployment History</h2>
                  <span className="chip tabular-nums">{deployments.length}</span>
                </div>
                <p className="panel-caption mt-0.5">
                  Select a build to inspect logs, promote a previous image version, or trigger a fresh deploy.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11.5px] text-muted">
                  <input
                    type="checkbox"
                    checked={noCache}
                    onChange={(e) => setNoCache(e.target.checked)}
                    className="accent-[#fafafa]"
                  />
                  Clear cache (--no-cache)
                </label>

                <button
                  type="button"
                  onClick={() => void loadDeployments()}
                  disabled={deploymentsLoading}
                  className="btn-secondary h-8 px-3 text-[11.5px]"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${deploymentsLoading ? "animate-spin" : ""}`}
                    strokeWidth={1.75}
                  />
                  Refresh
                </button>

                <button
                  type="button"
                  onClick={() => void triggerRedeploy()}
                  disabled={deploying || Boolean(activeDep)}
                  className="btn-primary h-8 px-3 text-[11.5px]"
                >
                  <Rocket className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Redeploy
                </button>
              </div>
            </div>

            {deploymentsLoading && deployments.length === 0 ? (
              <div className="space-y-2 p-5">
                <div className="skeleton h-12 w-full" />
                <div className="skeleton h-12 w-full" />
              </div>
            ) : deployments.length === 0 ? (
              <div className="p-8 text-center text-[12px] text-dim">
                No deployments recorded yet for {project.name}.
              </div>
            ) : (
              <div className="divide-y divide-line">
                {deployments.map((dep) => {
                  const isCurrent = project.currentDeploymentId === dep.id;
                  const isSelected = selectedLogDeployment?.id === dep.id && logMode === "build";
                  const canRollback = dep.status === "success" && !isCurrent;
                  const isRunningDep = dep.status === "running" || dep.status === "queued";
                  return (
                    <div
                      key={dep.id}
                      className={`flex flex-col gap-3 px-5 py-3.5 transition-colors duration-150 lg:flex-row lg:items-center lg:justify-between ${
                        isSelected ? "bg-raised/60" : "hover:bg-raised/30"
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[12px] font-semibold tabular-nums text-fg">
                            #{dep.id}
                          </span>
                          <StatusBadge status={dep.status} />
                          {isCurrent ? (
                            <span className="rounded border border-[#22c55e]/25 bg-[#22c55e]/10 px-1.5 py-0.5 text-[10px] font-medium text-[#22c55e]">
                              Production
                            </span>
                          ) : null}
                          <span className="font-mono text-[11px] text-dim">{dep.branch}</span>
                          <span className="font-mono text-[11px] text-muted">
                            {shortSha(dep.commitSha)}
                          </span>
                          <span className="truncate text-[12px] text-muted">
                            {dep.commitMessage || "Manual deployment"}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums text-dim">
                          <span>Duration: {durationBetween(dep.startedAt, dep.finishedAt)}</span>
                          <span>·</span>
                          <span title={formatShortDate(dep.createdAt)}>{timeAgo(dep.createdAt)}</span>
                          {dep.hostPort ? (
                            <>
                              <span>·</span>
                              <span>:{dep.hostPort}</span>
                            </>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedLogDeploymentId(dep.id);
                            setLogMode("build");
                          }}
                          className={`btn-secondary h-7 px-2.5 text-[11px] ${
                            isSelected ? "border-[#fafafa] text-fg" : ""
                          }`}
                        >
                          <ScrollText className="h-3 w-3" strokeWidth={1.75} />
                          View Logs
                        </button>

                        {canRollback ? (
                          <button
                            type="button"
                            onClick={() => void handleRollback(dep)}
                            disabled={Boolean(rollingBackId)}
                            className="btn-secondary h-7 px-2.5 text-[11px]"
                          >
                            {rollingBackId === dep.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" strokeWidth={1.75} />
                            ) : (
                              <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                            )}
                            Rollback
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
                          <RotateCw className="h-3 w-3" strokeWidth={1.75} />
                          Redeploy
                        </button>

                        <button
                          type="button"
                          onClick={() => setConfirmDeleteDep(dep)}
                          disabled={isRunningDep}
                          className="icon-btn h-7 w-7 hover:border-danger/30 hover:text-danger disabled:opacity-40"
                          title="Delete deployment"
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      ) : tab === "domains" ? (
        <ProjectDomainsTab
          project={project}
          onUpdated={(updated) => {
            setProject(updated);
            onProjectUpdated(updated);
          }}
        />
      ) : tab === "environment" ? (
        <section className="panel overflow-hidden">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Environment Variables</h2>
              <p className="panel-caption mt-0.5">
                Injected during build via <code className="font-mono">.env.local</code> and at
                runtime via <code className="font-mono">--env-file</code>. Values are masked from build logs.
              </p>
            </div>
            <KeyRound className="h-4 w-4 text-dim" strokeWidth={1.75} />
          </div>

          <div className="space-y-4 p-5">
            {envLoading && !envLoaded ? (
              <div className="space-y-2">
                <div className="skeleton h-8 w-48" />
                <div className="skeleton h-12 w-full" />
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
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
                  <span className="text-[11.5px] text-dim">
                    {envDirty
                      ? "Unsaved changes — redeploy after saving to apply updates to running containers."
                      : "Redeploy after saving to apply updated variables."}
                  </span>
                  <button
                    type="button"
                    onClick={() => void saveEnv()}
                    disabled={envSaving || (!envDirty && envLoaded)}
                    className="btn-primary h-9 px-4"
                  >
                    {envSaving ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                    ) : (
                      <Save className="h-3.5 w-3.5" strokeWidth={1.75} />
                    )}
                    {envSaving ? "Saving…" : "Save Changes"}
                  </button>
                </div>
              </>
            )}
          </div>
        </section>
      ) : tab === "webhooks" ? (
        <ProjectWebhooksTab
          project={project}
          onUpdated={(updated) => {
            setProject(updated);
            onProjectUpdated(updated);
          }}
        />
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
        className="max-w-[460px] overflow-hidden rounded-lg border border-red-500/25 bg-panel shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
      >
        {confirmDeleteDep ? (
          <div className="space-y-4 p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-danger/30 bg-danger/10 text-danger">
                  <AlertTriangle className="h-4 w-4" strokeWidth={1.75} />
                </span>
                <div>
                  <h3 id="delete-deployment-title" className="text-[14px] font-semibold text-fg">
                    Delete deployment #{confirmDeleteDep.id}?
                  </h3>
                  <p className="mt-1 text-[11.5px] leading-5 text-muted">
                    Removes the stored log file, unused Docker image tag, and database record.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setConfirmDeleteDep(null)}
                className="icon-btn h-7 w-7"
                aria-label="Close"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </div>

            {project.currentDeploymentId === confirmDeleteDep.id ? (
              <div className="rounded-md border border-[#eab308]/30 bg-[#eab308]/10 px-3 py-2 text-[11.5px] text-[#eab308]">
                Warning: this is currently the active live deployment. Deleting it will stop and
                remove the running container.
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
                  <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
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

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowRight,
  Boxes,
  CheckCircle2,
  ChevronRight,
  Container as ContainerIcon,
  Cpu,
  GitBranch,
  History,
  MemoryStick,
  Rocket,
  ScrollText,
  Server,
  TriangleAlert,
} from "lucide-react";
import { api } from "@/lib/api";
import { durationBetween, formatBytes, formatUptime, shortSha, successRate, timeAgo } from "@/lib/format";
import type { Deployment, ServerStats, ViewId } from "@/lib/types";
import PageHeader from "@/components/page-header";
import AnimatedNumber from "@/components/animated-number";
import StatusBadge from "@/components/status-badge";
import { useSocket } from "@/components/socket-provider";

const PIPELINE = [
  { label: "Prepare workspace", command: "workspace" },
  { label: "Clone repository", command: "git clone --depth 1" },
  { label: "Run tests", command: "optional" },
  { label: "Build image", command: "docker build" },
  { label: "Push image", command: "docker push" },
  { label: "Stop previous", command: "docker stop" },
  { label: "Start container", command: "docker run" },
];

function Sparkline({ values }: { values: number[] }) {
  const width = 620;
  const height = 46;
  const padded = values.length > 1 ? values : [values[0] ?? 0, values[0] ?? 0];
  const step = width / Math.max(1, padded.length - 1);
  const points = padded.map((value, index) => {
    const x = index * step;
    const y = height - (Math.max(0, Math.min(100, value)) / 100) * (height - 6) - 3;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const line = points.join(" ");
  const area = `0,${height} ${line} ${width},${height}`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className="h-11 w-full"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="cpu-history-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#A3E635" stopOpacity="0.14" />
          <stop offset="100%" stopColor="#A3E635" stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0.25, 0.5, 0.75].map((ratio) => (
        <line
          key={ratio}
          x1="0"
          x2={width}
          y1={height * ratio}
          y2={height * ratio}
          stroke="rgba(255,255,255,0.045)"
          strokeDasharray="3 5"
          strokeWidth="1"
        />
      ))}
      <polygon points={area} fill="url(#cpu-history-fill)" />
      <polyline
        points={line}
        fill="none"
        stroke="#A3E635"
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

function StatCell({
  icon: Icon,
  label,
  value,
  suffix,
  detail,
  accent = false,
}: {
  icon: typeof Rocket;
  label: string;
  value: number | null;
  suffix?: string;
  detail: string;
  accent?: boolean;
}) {
  return (
    <div className="bg-panel px-4 py-4 lg:px-5">
      <div className="flex items-center gap-2">
        <Icon className={`h-3.5 w-3.5 ${accent ? "text-accent" : "text-dim"}`} strokeWidth={1.9} />
        <span className="text-[11px] text-muted">{label}</span>
      </div>
      <div className="mt-2.5 flex items-baseline gap-0.5">
        {value === null ? (
          <span className="skeleton block h-7 w-12" />
        ) : (
          <>
            <AnimatedNumber
              value={value}
              className={`font-mono text-[26px] font-medium leading-none tracking-[-0.04em] tabular-nums ${
                accent ? "text-accent" : "text-fg"
              }`}
            />
            {suffix ? (
              <span className="font-mono text-[16px] leading-none text-muted">{suffix}</span>
            ) : null}
          </>
        )}
      </div>
      <p className="mt-2 truncate text-[10.5px] text-dim">{detail}</p>
    </div>
  );
}

function MetricRow({
  label,
  value,
  detail,
  tone,
}: {
  label: string;
  value: number | null;
  detail: string;
  tone: string;
}) {
  return (
    <div>
      <div className="flex items-end justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-muted">{label}</span>
        </div>
        <div className="flex items-baseline gap-2">
          <span className="font-mono text-[13px] tabular-nums text-fg">
            {value === null ? "--" : `${value.toFixed(1)}%`}
          </span>
          <span className="text-[10px] text-dim">{detail}</span>
        </div>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/[0.055]">
        <div
          className={`h-full rounded-full transition-[width] duration-500 ${tone}`}
          style={{ width: `${Math.min(100, Math.max(0, value ?? 0))}%` }}
        />
      </div>
    </div>
  );
}

function toneFor(value: number): string {
  if (value >= 85) return "bg-danger";
  if (value >= 70) return "bg-warn";
  return "bg-accent";
}

export default function DashboardView({
  stats,
  onNavigate,
  onOpenLogs,
}: {
  stats: ServerStats | null;
  onNavigate: (view: ViewId) => void;
  onOpenLogs: (deployment: Deployment) => void;
}) {
  const { socket, connected } = useSocket();
  const [recent, setRecent] = useState<Deployment[]>([]);
  const [recentLoading, setRecentLoading] = useState(true);
  const [recentError, setRecentError] = useState<string | null>(null);
  const [cpuHistory, setCpuHistory] = useState<number[]>([]);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!stats) return;
    setCpuHistory((current) => [...current.slice(-29), stats.cpuUsage]);
  }, [stats]);

  const loadRecent = useCallback(async () => {
    try {
      const deployments = await api.getDeployments(8);
      if (mountedRef.current) {
        setRecent(deployments);
        setRecentError(null);
      }
    } catch (error) {
      if (mountedRef.current) {
        setRecentError(error instanceof Error ? error.message : "Could not load deployments.");
      }
    } finally {
      if (mountedRef.current) setRecentLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRecent();
  }, [loadRecent]);

  useEffect(() => {
    if (!socket) return;

    const onDeploymentUpdate = (deployment: Deployment) => {
      setRecent((current) => {
        const without = current.filter((item) => item.id !== deployment.id);
        return [deployment, ...without].sort((a, b) => b.id - a.id).slice(0, 8);
      });
      setRecentLoading(false);
      setRecentError(null);
    };

    socket.on("deployment:update", onDeploymentUpdate);
    return () => {
      socket.off("deployment:update", onDeploymentUpdate);
    };
  }, [socket]);

  const successPct = successRate(stats?.successfulDeployments ?? 0, stats?.totalDeployments ?? 0);
  const activeBuilds = (stats?.runningDeployments ?? 0) + (stats?.queuedDeployments ?? 0);
  const dockerReady = stats?.docker.available ?? false;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Overview"
        description="Deployment activity, pipeline health and host telemetry at a glance."
        actions={
          <button
            type="button"
            onClick={() => onNavigate("history")}
            className="btn-secondary"
          >
            <History className="h-3.5 w-3.5" />
            View deployments
          </button>
        }
      />

      <section className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line lg:grid-cols-4">
        <StatCell
          icon={Rocket}
          label="Total deployments"
          value={stats?.totalDeployments ?? null}
          detail={
            stats ? `${stats.successfulDeployments} completed successfully` : "reading database"
          }
        />
        <StatCell
          icon={CheckCircle2}
          label="Success rate"
          value={stats ? successPct : null}
          suffix="%"
          detail={stats ? `${stats.failedDeployments} failed runs` : "reading database"}
          accent={Boolean(stats && successPct >= 80)}
        />
        <StatCell
          icon={Activity}
          label="Active runs"
          value={stats ? activeBuilds : null}
          detail={activeBuilds > 0 ? "pipeline currently executing" : "all pipelines idle"}
          accent={activeBuilds > 0}
        />
        <StatCell
          icon={ContainerIcon}
          label="Running containers"
          value={stats?.runningContainers ?? null}
          detail={
            !stats
              ? "checking Docker"
              : dockerReady
                ? stats.docker.version
                  ? `Docker Engine v${stats.docker.version}`
                  : "Docker Engine connected"
                : "Docker daemon unavailable"
          }
        />
      </section>

      {activeBuilds > 0 ? (
        <button
          type="button"
          onClick={() => onNavigate("history")}
          className="group flex w-full items-center gap-3 rounded-lg border border-accent/15 bg-accent/[0.05] px-4 py-3 text-left transition hover:bg-accent/[0.075]"
        >
          <span className="relative flex h-2 w-2 shrink-0">
            <span className="absolute inline-flex h-full w-full animate-soft-pulse rounded-full bg-accent" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-accent" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[12px] font-medium text-fg">
              {activeBuilds} deployment{activeBuilds === 1 ? "" : "s"} in progress
            </p>
            <p className="mt-0.5 text-[11px] text-muted">
              Pipeline output is streaming live over the realtime connection.
            </p>
          </div>
          <span className="flex shrink-0 items-center gap-1 text-[11px] font-medium text-accent">
            Open runs
            <ArrowRight className="h-3 w-3 transition group-hover:translate-x-0.5" />
          </span>
        </button>
      ) : null}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(320px,0.85fr)]">
        <section className="self-start overflow-hidden rounded-lg border border-line bg-panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Recent deployments</h2>
              <p className="panel-caption mt-0.5">Latest pipeline runs on this host</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("history")}
              className="btn-ghost h-7"
            >
              View all
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {recentLoading ? (
            <div>
              {[0, 1, 2, 3, 4].map((row) => (
                <div
                  key={row}
                  className="flex items-center gap-3 border-b border-line/60 px-4 py-3 last:border-b-0"
                >
                  <div className="skeleton h-5 w-[78px]" />
                  <div className="flex-1 space-y-1.5">
                    <div className="skeleton h-3 w-36" />
                    <div className="skeleton h-2.5 w-52 max-w-full" />
                  </div>
                  <div className="skeleton h-2.5 w-14" />
                </div>
              ))}
            </div>
          ) : recentError ? (
            <div className="p-4">
              <div className="flex items-center gap-2 rounded-md border border-danger/20 bg-danger/[0.05] px-3 py-2.5">
                <TriangleAlert className="h-3.5 w-3.5 shrink-0 text-danger" />
                <p className="min-w-0 flex-1 text-[11.5px] text-danger/90">{recentError}</p>
                <button
                  type="button"
                  onClick={() => void loadRecent()}
                  className="shrink-0 text-[10.5px] font-medium text-danger hover:text-[#fca5a5]"
                >
                  Retry
                </button>
              </div>
            </div>
          ) : recent.length === 0 ? (
            <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-line bg-raised text-dim">
                  <Rocket className="h-4 w-4" strokeWidth={1.8} />
                </span>
                <div className="min-w-0">
                  <p className="text-[12px] font-medium text-fg">No deployments yet</p>
                  <p className="mt-0.5 text-[11px] leading-5 text-muted">
                    Connect a GitHub repository with a Dockerfile to run your first pipeline.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate("projects")}
                className="btn-primary h-8 shrink-0 self-start sm:self-auto"
              >
                <GitBranch className="h-3.5 w-3.5" />
                Connect a repository
              </button>
            </div>
          ) : (
            <div>
              {recent.map((deployment) => (
                <button
                  key={deployment.id}
                  type="button"
                  onClick={() => onOpenLogs(deployment)}
                  className="group flex w-full items-center gap-3 border-t border-line/60 px-4 py-3 text-left transition first:border-t-0 hover:bg-white/[0.025]"
                >
                  <StatusBadge
                    status={deployment.status}
                    className="min-w-[80px] justify-center"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[12.5px] font-medium text-fg">
                        {deployment.projectName}
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-dim">
                        #{deployment.id}
                      </span>
                      {deployment.status === "success" && deployment.hostPort ? (
                        <span className="hidden shrink-0 font-mono text-[10px] text-dim sm:inline">
                          :{deployment.hostPort}
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 truncate font-mono text-[10px] text-dim">
                      {shortSha(deployment.commitSha)} · {deployment.branch}
                      <span className="hidden lg:inline">
                        {" "}
                        · {deployment.trigger === "webhook" ? "webhook" : "manual"}
                      </span>
                    </p>
                  </div>
                  <div className="hidden min-w-0 flex-1 xl:block">
                    <p className="truncate text-[11.5px] text-muted">
                      {deployment.commitMessage ||
                        (deployment.status === "failed"
                          ? "No commit metadata"
                          : "Waiting for git metadata…")}
                    </p>
                  </div>
                  <div className="hidden w-[82px] shrink-0 text-right sm:block">
                    <p className="font-mono text-[11px] tabular-nums text-muted">
                      {durationBetween(deployment.startedAt, deployment.finishedAt)}
                    </p>
                    <p className="mt-1 text-[10px] text-dim">{timeAgo(deployment.createdAt)}</p>
                  </div>
                  <ScrollText className="h-3.5 w-3.5 shrink-0 text-dim transition group-hover:text-fg" />
                </button>
              ))}
            </div>
          )}
        </section>

        <div className="space-y-5">
          <section className="overflow-hidden rounded-lg border border-line bg-panel">
            <div className="panel-header">
              <div className="flex items-center gap-2">
                <Server className="h-3.5 w-3.5 text-dim" />
                <h2 className="panel-title">Host health</h2>
              </div>
              <span className="flex items-center gap-1.5 text-[10.5px] text-muted">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    connected ? "bg-accent animate-soft-pulse" : "bg-danger"
                  }`}
                />
                {connected ? "Live" : "Offline"}
              </span>
            </div>

            <div className="p-4">
              <div className="space-y-4">
                <MetricRow
                  label="CPU usage"
                  value={stats?.cpuUsage ?? null}
                  detail={stats ? `${stats.cpuCount} vCPU` : "sampling"}
                  tone={toneFor(stats?.cpuUsage ?? 0)}
                />
                <MetricRow
                  label="Memory usage"
                  value={stats?.memoryUsage ?? null}
                  detail={
                    stats
                      ? `${formatBytes(stats.memoryUsed)} / ${formatBytes(stats.memoryTotal)}`
                      : "sampling"
                  }
                  tone={toneFor(stats?.memoryUsage ?? 0)}
                />
              </div>

              <div className="mt-4">
                <div className="flex items-center justify-between text-[10px] text-dim">
                  <span>CPU history</span>
                  <span className="font-mono">last {Math.max(cpuHistory.length - 1, 0) * 4}s</span>
                </div>
                <div className="mt-1">
                  <Sparkline values={cpuHistory} />
                </div>
              </div>

              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 border-t border-line pt-3 text-[11px]">
                <div>
                  <dt className="text-dim">Uptime</dt>
                  <dd className="mt-0.5 font-mono text-[11px] text-muted">
                    {stats ? formatUptime(stats.uptime) : "--"}
                  </dd>
                </div>
                <div>
                  <dt className="text-dim">Load average</dt>
                  <dd className="mt-0.5 font-mono text-[11px] text-muted">
                    {stats ? stats.loadAvg.map((v) => v.toFixed(2)).join("  ") : "--"}
                  </dd>
                </div>
                <div>
                  <dt className="text-dim">Node</dt>
                  <dd className="mt-0.5 font-mono text-[11px] text-muted">
                    {stats?.nodeVersion || "--"}
                  </dd>
                </div>
                <div>
                  <dt className="text-dim">Kernel</dt>
                  <dd className="mt-0.5 truncate font-mono text-[11px] text-muted" title={stats?.release}>
                    {stats?.release || "--"}
                  </dd>
                </div>
              </dl>

              <div
                className={`mt-4 flex items-center gap-2.5 rounded-md border px-3 py-2.5 ${
                  dockerReady
                    ? "border-line bg-white/[0.018]"
                    : "border-warn/20 bg-warn/[0.04]"
                }`}
              >
                <Boxes
                  className={`h-4 w-4 shrink-0 ${dockerReady ? "text-dim" : "text-warn"}`}
                  strokeWidth={1.8}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-medium text-fg">Docker Engine</p>
                  <p
                    className="mt-0.5 truncate font-mono text-[10px] text-dim"
                    title={dockerReady ? stats?.docker.socket : stats?.docker.error || ""}
                  >
                    {dockerReady
                      ? stats?.docker.version
                        ? `v${stats.docker.version} · ${stats.docker.socket}`
                        : stats?.docker.socket || "/var/run/docker.sock"
                      : stats?.docker.error || "daemon unreachable"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate("settings")}
                  className={`shrink-0 text-[10px] font-medium transition ${
                    dockerReady ? "text-dim hover:text-fg" : "text-warn hover:text-[#fcd34d]"
                  }`}
                >
                  {dockerReady ? "Details" : "Setup"}
                </button>
              </div>
            </div>
          </section>

          <section className="overflow-hidden rounded-lg border border-line bg-panel">
            <div className="panel-header">
              <div className="flex items-center gap-2">
                <GitBranch className="h-3.5 w-3.5 text-dim" />
                <h2 className="panel-title">Pipeline</h2>
              </div>
              <span className="font-mono text-[10px] text-dim">7 stages</span>
            </div>
            <div className="p-2">
              {PIPELINE.map((stage, index) => (
                <div
                  key={stage.label}
                  className="flex h-8 items-center gap-3 rounded-md px-2 transition hover:bg-white/[0.025]"
                >
                  <span className="w-4 shrink-0 font-mono text-[10px] tabular-nums text-dim">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[11.5px] text-muted">
                    {stage.label}
                  </span>
                  <code className="shrink-0 font-mono text-[9.5px] text-dim">
                    {stage.command}
                  </code>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  Boxes,
  CheckCircle2,
  ChevronRight,
  CloudUpload,
  Container,
  GitBranch,
  History,
  Radio,
  Rocket,
  ScrollText,
  ShieldCheck,
  Square,
  TestTube2,
  Timer,
  TriangleAlert,
  XCircle,
  Zap,
} from "lucide-react";
import { api } from "@/lib/api";
import { durationBetween, successRate, timeAgo } from "@/lib/format";
import type { Deployment, ServerStats, ViewId } from "@/lib/types";
import KpiCard from "@/components/kpi-card";
import HealthWidget from "@/components/health-widget";
import StatusBadge from "@/components/status-badge";
import EmptyState from "@/components/empty-state";
import { useSocket } from "@/components/socket-provider";

const PIPELINE_STEPS = [
  { label: "Prepare deployment", detail: "verify Docker + workspace", icon: ShieldCheck },
  { label: "Clone repository", detail: "git clone --depth 1", icon: GitBranch },
  { label: "Run tests", detail: "optional shell command", icon: TestTube2 },
  { label: "Build Docker image", detail: "tagged project:v<id>", icon: Boxes },
  { label: "Push registry", detail: "optional Docker Hub push", icon: CloudUpload },
  { label: "Stop old container", detail: "release current host port", icon: Square },
  { label: "Start new container", detail: "auto host port 8001+", icon: Rocket },
];

function PipelinePanel({
  stats,
  onNavigate,
}: {
  stats: ServerStats | null;
  onNavigate: (view: ViewId) => void;
}) {
  const activeBuilds = (stats?.runningDeployments ?? 0) + (stats?.queuedDeployments ?? 0);

  return (
    <motion.section
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, delay: 0.18 }}
      className="surface-elevated flex h-full flex-col overflow-hidden"
    >
      <div className="panel-heading">
        <div>
          <p className="muted-label">Delivery pipeline</p>
          <h2 className="mt-1 text-sm font-semibold text-zinc-100">CI/CD stages</h2>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[9px] font-semibold uppercase tracking-[0.14em] ${
            activeBuilds > 0
              ? "border-sky-500/25 bg-sky-500/[0.08] text-sky-300"
              : "border-emerald-500/20 bg-emerald-500/[0.06] text-emerald-300"
          }`}
        >
          <span className="relative flex h-1.5 w-1.5">
            {activeBuilds > 0 ? (
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-sky-400 opacity-60" />
            ) : null}
            <span
              className={`relative h-1.5 w-1.5 rounded-full ${
                activeBuilds > 0 ? "bg-sky-400" : "bg-emerald-400"
              }`}
            />
          </span>
          {activeBuilds > 0 ? `${activeBuilds} active` : "Idle"}
        </span>
      </div>

      <div className="flex flex-1 flex-col p-5">
        <div className="relative space-y-0">
          {PIPELINE_STEPS.map((step, index) => {
            const Icon = step.icon;
            return (
              <div key={step.label} className="relative flex gap-3 pb-4 last:pb-0">
                {index < PIPELINE_STEPS.length - 1 ? (
                  <span className="absolute left-[13px] top-7 h-[calc(100%-16px)] w-px bg-gradient-to-b from-white/10 to-white/[0.03]" />
                ) : null}
                <span
                  className={`relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${
                    index === 0 && activeBuilds > 0
                      ? "border-sky-500/30 bg-sky-500/10 text-sky-400"
                      : "border-white/10 bg-white/[0.03] text-zinc-500"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0 flex-1 pt-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-medium text-zinc-300">{step.label}</p>
                    <span className="font-mono text-[9px] text-zinc-700">
                      0{index + 1}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate font-mono text-[9px] text-zinc-600">
                    {step.detail}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-auto space-y-2 pt-4">
          <div className="flex items-center justify-between rounded-lg border border-white/[0.07] bg-white/[0.02] px-3 py-2.5">
            <div className="flex items-center gap-2">
              <Timer className="h-3.5 w-3.5 text-zinc-600" />
              <span className="text-[10px] text-zinc-500">Deployments processed</span>
            </div>
            <span className="font-mono text-[11px] text-zinc-300">
              {stats?.totalDeployments ?? "—"}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onNavigate("projects")}
              className="btn-secondary h-8 px-2 text-[11px]"
            >
              Projects
              <ArrowRight className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate("history")}
              className="btn-secondary h-8 px-2 text-[11px]"
            >
              History
              <History className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>
    </motion.section>
  );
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
  const { socket } = useSocket();
  const [recent, setRecent] = useState<Deployment[]>([]);
  const [recentLoading, setRecentLoading] = useState(true);
  const [recentError, setRecentError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadRecent = useCallback(async () => {
    try {
      const deployments = await api.getDeployments(6);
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
        return [deployment, ...without].sort((a, b) => b.id - a.id).slice(0, 6);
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

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          title="Total Deployments"
          value={stats?.totalDeployments ?? null}
          hint={stats ? `${activeBuilds} active build${activeBuilds === 1 ? "" : "s"}` : "Waiting for telemetry"}
          icon={Rocket}
          accent="sky"
          index={0}
        />
        <KpiCard
          title="Successful Deployments"
          value={stats?.successfulDeployments ?? null}
          hint={stats ? `${successPct}% overall success rate` : "Waiting for telemetry"}
          icon={CheckCircle2}
          accent="emerald"
          index={1}
        />
        <KpiCard
          title="Failed Deployments"
          value={stats?.failedDeployments ?? null}
          hint={
            stats?.failedDeployments
              ? "Open deployment history to inspect logs"
              : "No failed pipelines recorded"
          }
          icon={XCircle}
          accent="rose"
          index={2}
        />
        <KpiCard
          title="Running Containers"
          value={stats?.runningContainers ?? null}
          hint={
            stats
              ? stats.docker.available
                ? `Docker engine${stats.docker.version ? ` v${stats.docker.version}` : ""}`
                : "Docker daemon offline"
              : "Waiting for telemetry"
          }
          icon={Container}
          accent="amber"
          index={3}
        />
      </div>

      <AnimatePresence initial={false}>
        {activeBuilds > 0 ? (
          <motion.button
            type="button"
            onClick={() => onNavigate("history")}
            initial={{ opacity: 0, y: -8, height: 0 }}
            animate={{ opacity: 1, y: 0, height: "auto" }}
            exit={{ opacity: 0, y: -8, height: 0 }}
            className="group flex w-full items-center gap-3 overflow-hidden rounded-xl border border-sky-500/20 bg-sky-500/[0.055] px-4 py-3 text-left transition hover:bg-sky-500/[0.08]"
          >
            <span className="relative flex h-2 w-2 shrink-0">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-sky-400 opacity-60" />
              <span className="relative h-2 w-2 rounded-full bg-sky-400" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-sky-200">
                {activeBuilds} pipeline{activeBuilds === 1 ? "" : "s"} in progress
              </p>
              <p className="text-[10px] text-sky-400/60">Live logs are streaming over Socket.io</p>
            </div>
            <span className="hidden items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-sky-300 sm:flex">
              View build history <ArrowRight className="h-3 w-3 transition group-hover:translate-x-0.5" />
            </span>
          </motion.button>
        ) : null}
      </AnimatePresence>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <HealthWidget stats={stats} />
        </div>
        <PipelinePanel stats={stats} onNavigate={onNavigate} />
      </div>

      <motion.section
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, delay: 0.24 }}
        className="surface-elevated overflow-hidden"
      >
        <div className="panel-heading">
          <div>
            <p className="muted-label">Recent activity</p>
            <h2 className="mt-1 text-sm font-semibold text-zinc-100">Recent deployments</h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigate("history")}
            className="btn-ghost h-8 px-2 text-[11px] text-zinc-400"
          >
            View all
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {recentLoading ? (
          <div className="space-y-0">
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className="flex items-center gap-3 border-t border-white/[0.05] px-5 py-3.5 first:border-t-0">
                <div className="skeleton h-5 w-16" />
                <div className="flex-1 space-y-1.5">
                  <div className="skeleton h-3 w-40" />
                  <div className="skeleton h-2.5 w-64 max-w-full" />
                </div>
                <div className="skeleton h-3 w-16" />
              </div>
            ))}
          </div>
        ) : recentError ? (
          <div className="p-5">
            <div className="flex items-center gap-2 rounded-lg border border-rose-500/20 bg-rose-500/[0.05] px-3 py-2.5">
              <TriangleAlert className="h-3.5 w-3.5 text-rose-400" />
              <p className="min-w-0 flex-1 text-xs text-rose-300">{recentError}</p>
              <button
                type="button"
                onClick={() => void loadRecent()}
                className="text-[10px] font-semibold uppercase tracking-wide text-rose-300 hover:text-rose-200"
              >
                Retry
              </button>
            </div>
          </div>
        ) : recent.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={Rocket}
              title="No deployments yet"
              description="Connect a GitHub repository and trigger your first pipeline. Build output will appear here in real time."
              action={
                <button type="button" onClick={() => onNavigate("projects")} className="btn-primary">
                  <GitBranch className="h-4 w-4" />
                  Connect a project
                </button>
              }
            />
          </div>
        ) : (
          <div>
            {recent.map((deployment, index) => (
              <motion.button
                key={deployment.id}
                type="button"
                onClick={() => onOpenLogs(deployment)}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: index * 0.03 }}
                className="group flex w-full items-center gap-3 border-t border-white/[0.05] px-4 py-3.5 text-left transition hover:bg-white/[0.025] first:border-t-0 sm:px-5"
              >
                <StatusBadge status={deployment.status} className="hidden sm:inline-flex" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-xs font-semibold text-zinc-200">
                      {deployment.projectName}
                    </span>
                    <span className="shrink-0 font-mono text-[9px] text-zinc-600">
                      #{deployment.id}
                    </span>
                    <span className="sm:hidden">
                      <StatusBadge status={deployment.status} />
                    </span>
                  </div>
                  <p className="mt-0.5 truncate font-mono text-[10px] text-zinc-500">
                    {deployment.commitMessage || "queued pipeline"}
                  </p>
                </div>
                <div className="hidden shrink-0 flex-col items-end gap-0.5 md:flex">
                  <span className="font-mono text-[10px] text-zinc-500">
                    {durationBetween(deployment.startedAt, deployment.finishedAt)}
                  </span>
                  <span className="text-[9px] text-zinc-600">{timeAgo(deployment.createdAt)}</span>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {deployment.status === "success" && deployment.hostPort ? (
                    <span className="hidden items-center gap-1 rounded-md border border-emerald-500/15 bg-emerald-500/[0.05] px-1.5 py-0.5 font-mono text-[9px] text-emerald-400/90 lg:inline-flex">
                      <Radio className="h-2.5 w-2.5" />:{deployment.hostPort}
                    </span>
                  ) : (
                    <ScrollText className="h-3.5 w-3.5 text-zinc-700 transition group-hover:text-zinc-400" />
                  )}
                  <ChevronRight className="h-3.5 w-3.5 text-zinc-700 transition group-hover:translate-x-0.5 group-hover:text-zinc-400" />
                </div>
              </motion.button>
            ))}
          </div>
        )}
      </motion.section>

      <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-2 text-[9px] uppercase tracking-[0.16em] text-zinc-700">
        <span className="inline-flex items-center gap-1.5">
          <Zap className="h-3 w-3 text-emerald-500/50" />
          Telemetry refreshes every 4 seconds
        </span>
        <span className="font-mono normal-case tracking-normal">
          {stats ? stats.serverTime.replace("T", " ").replace("Z", " UTC") : "awaiting server"}
        </span>
      </div>
    </div>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ChevronRight,
  GitBranch,
  History,
  Loader2,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  ScrollText,
  TriangleAlert,
} from "lucide-react";
import { api } from "@/lib/api";
import { durationBetween, formatShortDate, shortSha, timeAgo } from "@/lib/format";
import type { Deployment, Project } from "@/lib/types";
import StatusBadge from "@/components/status-badge";
import EmptyState from "@/components/empty-state";
import { useSocket } from "@/components/socket-provider";
import { useToast } from "@/components/toast-provider";

type Filter = "all" | "success" | "failed" | "active";

const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: "all", label: "All" },
  { id: "success", label: "Successful" },
  { id: "failed", label: "Failed" },
  { id: "active", label: "Active" },
];

function matchesFilter(deployment: Deployment, filter: Filter): boolean {
  if (filter === "all") return true;
  if (filter === "active") {
    return deployment.status === "queued" || deployment.status === "running";
  }
  return deployment.status === filter;
}

export default function DeploymentsView({
  onOpenLogs,
}: {
  onOpenLogs: (deployment: Deployment) => void;
}) {
  const { socket } = useSocket();
  const { pushToast } = useToast();
  const [deployments, setDeployments] = useState<Deployment[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [rollingBackId, setRollingBackId] = useState<number | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadData = useCallback(async (showSpinner = false) => {
    if (showSpinner) setRefreshing(true);
    try {
      const [deploymentsResponse, projectsResponse] = await Promise.all([
        api.getDeployments(200),
        api.getProjects(),
      ]);
      if (!mountedRef.current) return;
      setDeployments(deploymentsResponse);
      setProjects(projectsResponse);
      setError(null);
    } catch (loadError) {
      if (!mountedRef.current) return;
      setError(loadError instanceof Error ? loadError.message : "Could not load deployment history.");
    } finally {
      if (mountedRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!socket) return;

    const onDeploymentUpdate = (deployment: Deployment) => {
      setDeployments((current) => {
        const exists = current.some((item) => item.id === deployment.id);
        if (!exists) return [deployment, ...current];
        return current.map((item) => (item.id === deployment.id ? deployment : item));
      });

      if (deployment.status === "success" || deployment.status === "failed") {
        void loadData();
      }
    };

    socket.on("deployment:update", onDeploymentUpdate);
    return () => {
      socket.off("deployment:update", onDeploymentUpdate);
    };
  }, [socket, loadData]);

  const projectById = useMemo(
    () => new Map(projects.map((project) => [project.id, project])),
    [projects],
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return deployments.filter((deployment) => {
      if (!matchesFilter(deployment, filter)) return false;
      if (!query) return true;
      return [
        deployment.projectName,
        deployment.commitMessage || "",
        deployment.commitSha || "",
        deployment.branch,
        String(deployment.id),
      ]
        .join(" ")
        .toLowerCase()
        .includes(query);
    });
  }, [deployments, filter, search]);

  const counts = useMemo(
    () => ({
      all: deployments.length,
      success: deployments.filter((item) => item.status === "success").length,
      failed: deployments.filter((item) => item.status === "failed").length,
      active: deployments.filter((item) => item.status === "running" || item.status === "queued").length,
    }),
    [deployments],
  );

  const rollback = async (deployment: Deployment) => {
    if (rollingBackId) return;
    setRollingBackId(deployment.id);
    try {
      const response = await api.rollbackDeployment(deployment.id);
      if (!mountedRef.current) return;
      pushToast({
        type: "success",
        title: "Rollback complete",
        message: response.message,
      });
      await loadData();
    } catch (rollbackError) {
      if (!mountedRef.current) return;
      pushToast({
        type: "error",
        title: "Rollback failed",
        message: rollbackError instanceof Error ? rollbackError.message : "Unexpected error.",
      });
    } finally {
      if (mountedRef.current) setRollingBackId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <p className="muted-label">Build ledger</p>
            <span className="rounded-full border border-white/10 bg-white/[0.03] px-1.5 py-0.5 font-mono text-[9px] text-zinc-500">
              latest {deployments.length}
            </span>
          </div>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-zinc-500">
            Every pipeline run with its commit, image tag and saved terminal output. Rollback
            re-launches a previous image without rebuilding.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadData(true)}
          disabled={refreshing}
          className="btn-secondary h-9 shrink-0 px-3 text-xs"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      <AnimatePresence initial={false}>
        {error ? (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="flex items-center gap-2 rounded-xl border border-rose-500/20 bg-rose-500/[0.05] px-4 py-3">
              <TriangleAlert className="h-4 w-4 shrink-0 text-rose-400" />
              <p className="min-w-0 flex-1 text-xs text-rose-300">{error}</p>
              <button
                type="button"
                onClick={() => void loadData(true)}
                className="text-[10px] font-semibold uppercase tracking-wide text-rose-300 hover:text-rose-200"
              >
                Retry
              </button>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-white/[0.07] bg-white/[0.02] p-1">
          {FILTERS.map((item) => {
            const active = filter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilter(item.id)}
                className={`relative rounded-md px-2.5 py-1.5 text-[11px] font-medium transition ${
                  active ? "text-zinc-100" : "text-zinc-500 hover:text-zinc-300"
                }`}
              >
                {active ? (
                  <motion.span
                    layoutId="deployment-filter"
                    className="absolute inset-0 rounded-md border border-white/10 bg-white/[0.07]"
                    transition={{ type: "spring", stiffness: 420, damping: 34 }}
                  />
                ) : null}
                <span className="relative flex items-center gap-1.5">
                  {item.label}
                  {counts[item.id] > 0 ? (
                    <span
                      className={`font-mono text-[9px] ${
                        item.id === "active" && counts.active > 0 ? "text-sky-400" : "text-zinc-600"
                      }`}
                    >
                      {counts[item.id]}
                    </span>
                  ) : null}
                  {item.id === "active" && counts.active > 0 ? (
                    <span className="h-1 w-1 animate-pulse rounded-full bg-sky-400" />
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-600" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search project, commit, branch…"
            className="input-field h-9 py-1.5 pl-9 text-xs"
          />
        </div>
      </div>

      <div className="surface-elevated overflow-hidden">
        <div className="panel-heading">
          <div>
            <p className="muted-label">Deployment records</p>
            <h2 className="mt-1 text-sm font-semibold text-zinc-100">
              {loading ? "Loading…" : `${filtered.length} matching deployment${filtered.length === 1 ? "" : "s"}`}
            </h2>
          </div>
          <div className="flex items-center gap-1.5 text-[10px] text-zinc-600">
            <Radio className="h-3 w-3 text-emerald-500/60" />
            realtime status
          </div>
        </div>

        {loading ? (
          <div className="space-y-4 p-5">
            {[0, 1, 2, 3, 4].map((row) => (
              <div key={row} className="flex items-center gap-4">
                <div className="skeleton h-8 w-8 rounded-lg" />
                <div className="flex-1 space-y-2">
                  <div className="skeleton h-3 w-40" />
                  <div className="skeleton h-2.5 w-72 max-w-full" />
                </div>
                <div className="skeleton h-5 w-16" />
                <div className="skeleton h-7 w-24" />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={History}
              title={deployments.length === 0 ? "No deployments recorded" : "No deployments match"}
              description={
                deployments.length === 0
                  ? "Deploy a connected project and the full pipeline log will be stored here for later inspection and rollback."
                  : "Change the status filter or clear the search query to see more build records."
              }
              action={
                deployments.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setFilter("all");
                      setSearch("");
                    }}
                    className="btn-secondary"
                  >
                    Clear filters
                  </button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[940px] border-collapse text-left">
              <thead>
                <tr className="border-b border-white/[0.06] text-[9px] uppercase tracking-[0.16em] text-zinc-600">
                  <th className="px-5 py-3 font-semibold">Deployment</th>
                  <th className="px-3 py-3 font-semibold">Commit</th>
                  <th className="px-3 py-3 font-semibold">Status</th>
                  <th className="hidden px-3 py-3 font-semibold xl:table-cell">Duration</th>
                  <th className="hidden px-3 py-3 font-semibold lg:table-cell">Created</th>
                  <th className="px-5 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((deployment, index) => {
                  const project = projectById.get(deployment.projectId);
                  const isCurrent = project?.currentDeploymentId === deployment.id;
                  const canRollback =
                    deployment.status === "success" &&
                    !isCurrent &&
                    Boolean(project);

                  return (
                    <motion.tr
                      key={deployment.id}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ delay: Math.min(index * 0.02, 0.2) }}
                      className="border-b border-white/[0.04] transition hover:bg-white/[0.02] last:border-b-0"
                    >
                      <td className="px-5 py-3.5">
                        <div className="flex items-start gap-2.5">
                          <span
                            className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border font-mono text-[10px] ${
                              deployment.status === "success"
                                ? "border-emerald-500/20 bg-emerald-500/[0.07] text-emerald-400"
                                : deployment.status === "failed"
                                  ? "border-rose-500/20 bg-rose-500/[0.07] text-rose-400"
                                  : "border-sky-500/20 bg-sky-500/[0.07] text-sky-400"
                            }`}
                          >
                            #{deployment.id}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="max-w-[190px] truncate text-[11px] font-semibold text-zinc-200">
                                {deployment.projectName}
                              </span>
                              {isCurrent ? (
                                <span className="inline-flex items-center gap-1 rounded border border-emerald-500/20 bg-emerald-500/[0.07] px-1 py-0.5 text-[8px] font-semibold uppercase tracking-[0.1em] text-emerald-400">
                                  <span className="h-1 w-1 rounded-full bg-emerald-400" />
                                  current
                                </span>
                              ) : null}
                            </div>
                            <p className="mt-0.5 max-w-[240px] truncate font-mono text-[9px] text-zinc-600" title={deployment.image || ""}>
                              {deployment.image || "image pending"}
                            </p>
                            <p className="mt-0.5 text-[9px] text-zinc-700">
                              {deployment.trigger === "webhook" ? "webhook push" : "manual"} ·{" "}
                              {deployment.hostPort ? `host :${deployment.hostPort}` : deployment.branch}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="px-3 py-3.5">
                        <div className="flex items-start gap-2">
                          <span className="mt-0.5 shrink-0 rounded border border-white/[0.07] bg-white/[0.03] px-1.5 py-0.5 font-mono text-[9px] text-zinc-500">
                            {shortSha(deployment.commitSha)}
                          </span>
                          <div className="min-w-0">
                            <p className="max-w-[250px] truncate text-[10px] text-zinc-400" title={deployment.commitMessage || ""}>
                              {deployment.commitMessage || "Waiting for checkout…"}
                            </p>
                            <p className="mt-0.5 inline-flex items-center gap-1 text-[9px] text-zinc-600">
                              <GitBranch className="h-2.5 w-2.5" />
                              {deployment.branch}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="px-3 py-3.5">
                        <StatusBadge status={deployment.status} />
                        {deployment.status === "failed" && deployment.error ? (
                          <p
                            className="mt-1 max-w-[160px] truncate text-[9px] text-rose-400/70"
                            title={deployment.error}
                          >
                            {deployment.error}
                          </p>
                        ) : null}
                      </td>

                      <td className="hidden px-3 py-3.5 xl:table-cell">
                        <span className="font-mono text-[10px] text-zinc-500">
                          {durationBetween(deployment.startedAt, deployment.finishedAt)}
                        </span>
                      </td>

                      <td className="hidden px-3 py-3.5 lg:table-cell">
                        <span className="block text-[10px] text-zinc-500">
                          {formatShortDate(deployment.createdAt)}
                        </span>
                        <span className="text-[9px] text-zinc-600">{timeAgo(deployment.createdAt)}</span>
                      </td>

                      <td className="px-5 py-3.5">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenLogs(deployment)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1.5 text-[10px] font-medium text-zinc-400 transition hover:border-white/20 hover:text-zinc-100"
                          >
                            <ScrollText className="h-3 w-3" />
                            Logs
                          </button>

                          {canRollback ? (
                            <button
                              type="button"
                              onClick={() => void rollback(deployment)}
                              disabled={Boolean(rollingBackId)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/20 bg-amber-500/[0.06] px-2 py-1.5 text-[10px] font-medium text-amber-300 transition hover:bg-amber-500/[0.1] disabled:cursor-not-allowed disabled:opacity-50"
                              title={`Roll back to ${deployment.image}`}
                            >
                              {rollingBackId === deployment.id ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <RotateCcw className="h-3 w-3" />
                              )}
                              Rollback
                            </button>
                          ) : isCurrent ? (
                            <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/15 bg-emerald-500/[0.04] px-2 py-1.5 text-[9px] font-semibold uppercase tracking-[0.1em] text-emerald-400/80">
                              live
                              <Radio className="h-2.5 w-2.5" />
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-1.5 text-[9px] text-zinc-700">
                              <ChevronRight className="h-3 w-3" />
                              {deployment.status === "failed" ? "no rollback" : "—"}
                            </span>
                          )}
                        </div>
                      </td>
                    </motion.tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <p className="px-1 text-[9px] uppercase tracking-[0.14em] text-zinc-700">
        Showing the latest {deployments.length} pipeline runs stored in SQLite
      </p>
    </div>
  );
}

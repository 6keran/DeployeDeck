"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  GitBranch,
  History,
  Loader2,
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
import DockerfileGuide from "@/components/dockerfile-guide";
import EmptyState from "@/components/empty-state";
import PageHeader from "@/components/page-header";
import { useSocket } from "@/components/socket-provider";
import { useToast } from "@/components/toast-provider";

type Filter = "all" | "success" | "failed" | "active";

const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: "all", label: "All" },
  { id: "success", label: "Successful" },
  { id: "failed", label: "Failed" },
  { id: "active", label: "In progress" },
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
      const response = await api.rollbackProjectDeployment(deployment.projectId, deployment.id);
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

  const resetFilters = () => {
    setFilter("all");
    setSearch("");
  };

  const renderActions = (deployment: Deployment, project: Project | undefined) => {
    const isCurrent = project?.currentDeploymentId === deployment.id;
    const canRollback =
      deployment.status === "success" && !isCurrent && Boolean(project);

    return (
      <>
        <button
          type="button"
          onClick={() => onOpenLogs(deployment)}
          className="btn-secondary h-7 px-2 text-[11px]"
          title="Open build logs"
        >
          <ScrollText className="h-3 w-3" />
          Logs
        </button>

        {canRollback ? (
          <button
            type="button"
            onClick={() => void rollback(deployment)}
            disabled={Boolean(rollingBackId)}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-line bg-raised px-2 text-[11px] font-medium text-muted transition hover:border-line-strong hover:text-fg disabled:cursor-not-allowed disabled:opacity-50"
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
          <span className="inline-flex h-7 items-center gap-1.5 px-2 text-[10.5px] font-medium text-accent">
            <span className="h-1.5 w-1.5 rounded-full bg-accent" />
            Active
          </span>
        ) : (
          <span className="inline-flex h-7 items-center px-2 text-[10.5px] text-dim">—</span>
        )}
      </>
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Deployments"
        description="Build history, streamed logs and image rollbacks for every project on this host."
        meta={
          !loading ? (
            <span className="chip">
              {counts.active > 0 ? (
                <>
                  <span className="h-1.5 w-1.5 rounded-full bg-accent animate-soft-pulse" />
                  {counts.active} in progress
                </>
              ) : (
                <>
                  {deployments.length} total
                </>
              )}
            </span>
          ) : undefined
        }
        actions={
          <button
            type="button"
            onClick={() => void loadData(true)}
            disabled={refreshing}
            className="btn-secondary"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </button>
        }
      />

      {error ? (
        <div className="flex items-center gap-2 rounded-lg border border-danger/20 bg-danger/[0.05] px-4 py-2.5">
          <TriangleAlert className="h-3.5 w-3.5 shrink-0 text-danger" />
          <p className="min-w-0 flex-1 text-[11.5px] text-danger/90">{error}</p>
          <button
            type="button"
            onClick={() => void loadData(true)}
            className="shrink-0 text-[10.5px] font-medium text-danger hover:text-[#fca5a5]"
          >
            Retry
          </button>
        </div>
      ) : null}

      <section className="rounded-lg border border-line bg-panel p-4">
        <DockerfileGuide />
      </section>

      <section className="overflow-hidden rounded-lg border border-line bg-panel">
        <div className="flex flex-col gap-3 border-b border-line p-3 sm:flex-row sm:items-center sm:justify-between">
          <div
            role="tablist"
            aria-label="Filter deployments by status"
            className="flex flex-wrap items-center gap-0.5 rounded-md border border-line bg-[#0a0b0d] p-0.5"
          >
            {FILTERS.map((item) => {
              const active = filter === item.id;
              const countTone =
                item.id === "failed" && counts.failed > 0
                  ? "text-danger/90"
                  : item.id === "success" && counts.success > 0
                    ? "text-accent"
                    : item.id === "active" && counts.active > 0
                      ? "text-warn"
                      : "text-dim";
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(item.id)}
                  className={`flex h-7 items-center gap-1.5 rounded px-2.5 text-[11.5px] font-medium transition ${
                    active
                      ? "bg-raised text-fg shadow-[0_1px_0_rgba(255,255,255,0.035)_inset]"
                      : "text-muted hover:text-fg"
                  }`}
                >
                  {item.label}
                  <span className={`font-mono text-[10px] tabular-nums ${countTone}`}>
                    {counts[item.id]}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-dim" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search project, commit or branch"
              className="input-field h-8 pl-8 text-[11.5px]"
              aria-label="Search deployments"
            />
          </div>
        </div>

        {loading ? (
          <div className="divide-y divide-line/60">
            {[0, 1, 2, 3, 4].map((row) => (
              <div key={row} className="flex items-center gap-4 px-4 py-3.5">
                <div className="skeleton h-8 w-8" />
                <div className="flex-1 space-y-2">
                  <div className="skeleton h-3 w-40" />
                  <div className="skeleton h-2.5 w-72 max-w-full" />
                </div>
                <div className="skeleton h-5 w-20" />
                <div className="skeleton h-7 w-24" />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon={deployments.length === 0 ? History : Search}
              title={deployments.length === 0 ? "No deployments yet" : "No matching deployments"}
              description={
                deployments.length === 0
                  ? "Deploy a connected project to record logs and enable rollbacks."
                  : "Change the status filter or clear the search query."
              }
              action={
                deployments.length > 0 ? (
                  <button type="button" onClick={resetFilters} className="btn-secondary">
                    Clear filters
                  </button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <>
            <div className="divide-y divide-line/60 lg:hidden">
              {filtered.map((deployment) => {
                const project = projectById.get(deployment.projectId);
                const isCurrent = project?.currentDeploymentId === deployment.id;

                return (
                  <article key={deployment.id} className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <span
                          className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-md border font-mono text-[10px] tabular-nums ${
                            deployment.status === "success"
                              ? "border-line bg-raised text-muted"
                              : deployment.status === "failed"
                                ? "border-danger/25 bg-danger/[0.08] text-danger"
                                : "border-warn/25 bg-warn/[0.08] text-warn"
                          }`}
                          title={`Deployment #${deployment.id}`}
                        >
                          {deployment.id}
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="truncate text-[12.5px] font-medium text-fg">
                              {deployment.projectName}
                            </p>
                            {isCurrent ? (
                              <span className="inline-flex items-center gap-1 rounded border border-accent/20 bg-accent/[0.07] px-1.5 py-0.5 text-[9.5px] font-medium leading-none text-accent">
                                <span className="h-1 w-1 rounded-full bg-accent" />
                                Live
                              </span>
                            ) : null}
                          </div>
                          <p
                            className="mt-0.5 truncate font-mono text-[10px] text-dim"
                            title={deployment.image || ""}
                          >
                            {deployment.image || "image pending"}
                          </p>
                        </div>
                      </div>
                      <StatusBadge status={deployment.status} />
                    </div>

                    <div className="mt-3 rounded-md border border-line/70 bg-white/[0.012] px-2.5 py-2">
                      <div className="flex items-center gap-2">
                        <span className="shrink-0 rounded border border-line bg-white/[0.025] px-1.5 py-0.5 font-mono text-[9.5px] leading-none text-muted">
                          {shortSha(deployment.commitSha)}
                        </span>
                        <p
                          className="min-w-0 truncate text-[11px] text-muted"
                          title={deployment.commitMessage || ""}
                        >
                          {deployment.commitMessage ||
                            (deployment.status === "failed"
                              ? "No commit metadata"
                              : "Waiting for checkout…")}
                        </p>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-dim">
                        <span className="inline-flex items-center gap-1">
                          <GitBranch className="h-2.5 w-2.5" />
                          {deployment.branch}
                        </span>
                        <span className="text-line-strong">·</span>
                        <span>{deployment.trigger === "webhook" ? "webhook" : "manual"}</span>
                        <span className="text-line-strong">·</span>
                        <span>{formatShortDate(deployment.createdAt)}</span>
                      </div>
                    </div>

                    {deployment.status === "failed" && deployment.error ? (
                      <p
                        className="mt-2 line-clamp-2 break-words text-[10.5px] leading-4 text-danger/80"
                        title={deployment.error}
                      >
                        {deployment.error}
                      </p>
                    ) : deployment.hostPort ? (
                      <p className="mt-2 font-mono text-[10px] text-dim">:{deployment.hostPort}</p>
                    ) : null}

                    <div className="mt-3 flex items-center justify-between gap-2">
                      <p className="text-[10px] text-dim">
                        {timeAgo(deployment.createdAt)} ·{" "}
                        {durationBetween(deployment.startedAt, deployment.finishedAt)}
                      </p>
                      <div className="flex items-center gap-1.5">
                        {renderActions(deployment, project)}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            <div className="hidden overflow-x-auto lg:block">
            <table className="w-full min-w-[680px] border-collapse text-left">
              <thead>
                <tr className="border-b border-line bg-white/[0.015]">
                  <th className="px-4 py-2.5 table-heading font-medium">Deployment</th>
                  <th className="px-3 py-2.5 table-heading font-medium">Commit</th>
                  <th className="px-3 py-2.5 table-heading font-medium">Status</th>
                  <th className="hidden px-3 py-2.5 table-heading font-medium xl:table-cell">
                    Duration
                  </th>
                  <th className="hidden px-3 py-2.5 table-heading font-medium lg:table-cell">
                    Created
                  </th>
                  <th className="px-4 py-2.5 table-heading text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((deployment) => {
                  const project = projectById.get(deployment.projectId);
                  const isCurrent = project?.currentDeploymentId === deployment.id;

                  return (
                    <tr
                      key={deployment.id}
                      className="border-b border-line/70 transition last:border-b-0 hover:bg-white/[0.018]"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-start gap-2.5">
                          <span
                            className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-md border font-mono text-[10px] tabular-nums ${
                              deployment.status === "success"
                                ? "border-line bg-raised text-muted"
                                : deployment.status === "failed"
                                  ? "border-danger/25 bg-danger/[0.08] text-danger"
                                  : "border-warn/25 bg-warn/[0.08] text-warn"
                            }`}
                            title={`Deployment #${deployment.id}`}
                          >
                            {deployment.id}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="max-w-[190px] truncate text-[12.5px] font-medium text-fg">
                                {deployment.projectName}
                              </span>
                              {isCurrent ? (
                                <span className="inline-flex items-center gap-1 rounded border border-accent/20 bg-accent/[0.07] px-1.5 py-0.5 text-[9.5px] font-medium leading-none text-accent">
                                  <span className="h-1 w-1 rounded-full bg-accent" />
                                  Live
                                </span>
                              ) : null}
                            </div>
                            <p
                              className="mt-1 max-w-[240px] truncate font-mono text-[10px] text-dim"
                              title={deployment.image || ""}
                            >
                              {deployment.image || "image pending"}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="px-3 py-3">
                        <div className="flex items-start gap-2">
                          <span className="mt-0.5 shrink-0 rounded border border-line bg-white/[0.025] px-1.5 py-0.5 font-mono text-[9.5px] leading-none text-muted">
                            {shortSha(deployment.commitSha)}
                          </span>
                          <div className="min-w-0">
                            <p
                              className="max-w-[250px] truncate text-[11.5px] text-muted"
                              title={deployment.commitMessage || ""}
                            >
                              {deployment.commitMessage ||
                                (deployment.status === "failed"
                                  ? "No commit metadata"
                                  : "Waiting for checkout…")}
                            </p>
                            <p className="mt-0.5 inline-flex items-center gap-1 text-[10px] text-dim">
                              <GitBranch className="h-2.5 w-2.5" />
                              {deployment.branch}
                              <span className="text-line-strong">·</span>
                              {deployment.trigger === "webhook" ? "webhook" : "manual"}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="px-3 py-3">
                        <StatusBadge status={deployment.status} />
                        {deployment.status === "failed" && deployment.error ? (
                          <p
                            className="mt-1 max-w-[170px] truncate text-[10px] text-danger/75"
                            title={deployment.error}
                          >
                            {deployment.error}
                          </p>
                        ) : deployment.hostPort ? (
                          <p className="mt-1 font-mono text-[10px] text-dim">:{deployment.hostPort}</p>
                        ) : null}
                      </td>

                      <td className="hidden px-3 py-3 xl:table-cell">
                        <span className="font-mono text-[11px] tabular-nums text-muted">
                          {durationBetween(deployment.startedAt, deployment.finishedAt)}
                        </span>
                      </td>

                      <td className="hidden px-3 py-3 lg:table-cell">
                        <span className="block text-[11px] text-muted">
                          {formatShortDate(deployment.createdAt)}
                        </span>
                        <span className="mt-0.5 block text-[10px] text-dim">
                          {timeAgo(deployment.createdAt)}
                        </span>
                      </td>

                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          {renderActions(deployment, project)}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </>
        )}
      </section>

      {!loading && filtered.length > 0 ? (
        <p className="text-[10.5px] text-dim">
          Showing {filtered.length} of {deployments.length} deployments
          {search ? ` matching “${search}”` : ""}.
        </p>
      ) : null}
    </div>
  );
}

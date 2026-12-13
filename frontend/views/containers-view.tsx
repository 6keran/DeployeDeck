"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Boxes,
  Container as ContainerIcon,
  ExternalLink,
  Loader2,
  Play,
  RefreshCw,
  RotateCw,
  Square,
  Terminal,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { api, deployedAppUrl } from "@/lib/api";
import { formatShortDate } from "@/lib/format";
import type { ContainerInfo, ContainersResponse } from "@/lib/types";
import EmptyState from "@/components/empty-state";
import PageHeader from "@/components/page-header";
import StatusBadge from "@/components/status-badge";
import { useSocket } from "@/components/socket-provider";
import { useToast } from "@/components/toast-provider";

type ContainerAction = "start" | "stop" | "restart";

function SummaryCell({
  label,
  value,
  loading,
  accent = false,
}: {
  label: string;
  value: number;
  loading: boolean;
  accent?: boolean;
}) {
  return (
    <div className="bg-panel px-4 py-3.5">
      <p className="text-[10.5px] text-muted">{label}</p>
      {loading ? (
        <div className="skeleton mt-2 h-5 w-8" />
      ) : (
        <p
          className={`mt-1.5 font-mono text-[20px] font-medium leading-none tabular-nums ${
            accent ? "text-accent" : "text-fg"
          }`}
        >
          {value.toLocaleString()}
        </p>
      )}
    </div>
  );
}

export default function ContainersView() {
  const { socket } = useSocket();
  const { pushToast } = useToast();
  const [data, setData] = useState<ContainersResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [actionKey, setActionKey] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadContainers = useCallback(async (showSpinner = false) => {
    if (showSpinner) setRefreshing(true);
    try {
      const response = await api.getContainers();
      if (!mountedRef.current) return;
      setData(response);
      setFetchError(null);
    } catch (error) {
      if (!mountedRef.current) return;
      setFetchError(error instanceof Error ? error.message : "Could not load Docker containers.");
    } finally {
      if (mountedRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadContainers();
  }, [loadContainers]);

  useEffect(() => {
    if (!socket) return;
    const onChange = () => void loadContainers();
    socket.on("containers:changed", onChange);
    return () => {
      socket.off("containers:changed", onChange);
    };
  }, [socket, loadContainers]);

  useEffect(() => {
    const interval = window.setInterval(() => void loadContainers(), 15_000);
    return () => window.clearInterval(interval);
  }, [loadContainers]);

  const runAction = async (container: ContainerInfo, action: ContainerAction) => {
    const key = `${container.id}:${action}`;
    if (actionKey) return;
    setActionKey(key);
    try {
      const response = await api.containerAction(container.id, action);
      if (!mountedRef.current) return;
      pushToast({
        type: "success",
        title: `Container ${action === "stop" ? "stopped" : action === "start" ? "started" : "restarted"}`,
        message: response.message,
      });
      await loadContainers();
    } catch (error) {
      if (!mountedRef.current) return;
      pushToast({
        type: "error",
        title: `Could not ${action} container`,
        message: error instanceof Error ? error.message : "Docker request failed.",
      });
    } finally {
      if (mountedRef.current) setActionKey(null);
    }
  };

  const removeContainer = async (container: ContainerInfo) => {
    const key = `${container.id}:delete`;
    if (actionKey) return;
    setActionKey(key);
    try {
      const response = await api.deleteContainer(container.id);
      if (!mountedRef.current) return;
      pushToast({
        type: "success",
        title: "Container deleted",
        message: response.message,
      });
      setConfirmDelete(null);
      await loadContainers();
    } catch (error) {
      if (!mountedRef.current) return;
      pushToast({
        type: "error",
        title: "Could not delete container",
        message: error instanceof Error ? error.message : "Docker request failed.",
      });
    } finally {
      if (mountedRef.current) setActionKey(null);
    }
  };

  const containers = data?.containers ?? [];
  const running = containers.filter((container) => container.state === "running").length;
  const stopped = containers.length - running;
  const managed = containers.filter((container) => container.managed).length;
  const dockerAvailable = data?.dockerAvailable ?? null;
  const dockerError = data?.dockerAvailable === false ? data.error : null;

  const renderPorts = (container: ContainerInfo) => {
    const appUrl = deployedAppUrl(
      container.ports.find((port) => port.hostPort)?.hostPort ?? null,
    );

    return (
      <>
        <div className="flex flex-wrap gap-1">
          {container.ports.length === 0 ? (
            <span className="text-[10px] text-dim">none</span>
          ) : (
            container.ports.map((port, portIndex) => (
              <span
                key={`${port.containerPort}-${port.type}-${portIndex}`}
                className="inline-flex items-center gap-1 rounded border border-line bg-white/[0.025] px-1.5 py-0.5 font-mono text-[9.5px] leading-none text-muted"
              >
                {port.hostPort ? (
                  <>
                    <span className="text-accent">{port.hostPort}</span>
                    <span className="text-dim">→</span>
                  </>
                ) : null}
                {port.containerPort}/{port.type}
              </span>
            ))
          )}
        </div>
        {appUrl ? (
          <a
            href={appUrl}
            target="_blank"
            rel="noreferrer"
            className="mt-1.5 inline-flex items-center gap-1 text-[10px] text-accent transition hover:text-[#c2f56f]"
          >
            open
            <ExternalLink className="h-2.5 w-2.5" />
          </a>
        ) : null}
      </>
    );
  };

  const renderActions = (container: ContainerInfo) => {
    const isRunning = container.state === "running";
    const busyPrefix = `${container.id}:`;
    const busy = Boolean(actionKey?.startsWith(busyPrefix));

    return confirmDelete === container.id ? (
      <div className="flex items-center gap-1 rounded-md border border-danger/20 bg-danger/[0.06] p-1">
        <button
          type="button"
          onClick={() => void removeContainer(container)}
          disabled={Boolean(actionKey)}
          className="rounded px-2 py-0.5 text-[10px] font-medium text-danger transition hover:bg-danger/10 disabled:opacity-50"
        >
          {actionKey === `${container.id}:delete` ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            "Confirm delete"
          )}
        </button>
        <button
          type="button"
          onClick={() => setConfirmDelete(null)}
          className="rounded px-1.5 py-0.5 text-[10px] text-dim transition hover:bg-white/[0.05] hover:text-fg"
        >
          Cancel
        </button>
      </div>
    ) : (
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => void runAction(container, "start")}
          disabled={busy || isRunning}
          className="icon-btn h-7 w-7"
          title="Start container"
        >
          {actionKey === `${container.id}:start` ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <Play className="h-3 w-3" />
          )}
        </button>
        <button
          type="button"
          onClick={() => void runAction(container, "stop")}
          disabled={busy || !isRunning}
          className="icon-btn h-7 w-7"
          title="Stop container"
        >
          {actionKey === `${container.id}:stop` ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <Square className="h-3 w-3" />
          )}
        </button>
        <button
          type="button"
          onClick={() => void runAction(container, "restart")}
          disabled={busy || !isRunning}
          className="icon-btn h-7 w-7"
          title="Restart container"
        >
          {actionKey === `${container.id}:restart` ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <RotateCw className="h-3 w-3" />
          )}
        </button>
        <button
          type="button"
          onClick={() => setConfirmDelete(container.id)}
          disabled={busy}
          className="icon-btn h-7 w-7 hover:border-danger/30 hover:text-danger"
          title="Delete container"
        >
          <Trash2 className="h-3 w-3" />
        </button>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Containers"
        description="Docker workloads running on this host, with direct controls."
        meta={
          <span
            className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[10.5px] ${
              dockerAvailable
                ? "border-accent/15 bg-accent/[0.05] text-accent"
                : dockerAvailable === false
                  ? "border-warn/20 bg-warn/[0.06] text-warn"
                  : "border-line bg-panel text-dim"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                dockerAvailable
                  ? "bg-accent"
                  : dockerAvailable === false
                    ? "bg-warn"
                    : "bg-dim"
              }`}
            />
            {dockerAvailable === null
              ? "Checking Docker"
              : dockerAvailable
                ? "Docker connected"
                : "Docker unavailable"}
          </span>
        }
        actions={
          <button
            type="button"
            onClick={() => void loadContainers(true)}
            disabled={refreshing}
            className="btn-secondary"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </button>
        }
      />

      <section className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-4">
        <SummaryCell label="Running" value={running} loading={loading} accent={running > 0} />
        <SummaryCell label="Stopped" value={stopped} loading={loading} />
        <SummaryCell label="Managed" value={managed} loading={loading} />
        <SummaryCell label="Total" value={containers.length} loading={loading} />
      </section>

      {fetchError ? (
        <div className="flex items-center gap-2 rounded-lg border border-danger/20 bg-danger/[0.05] px-4 py-2.5">
          <TriangleAlert className="h-3.5 w-3.5 shrink-0 text-danger" />
          <p className="min-w-0 flex-1 text-[11.5px] text-danger/90">{fetchError}</p>
          <button
            type="button"
            onClick={() => void loadContainers(true)}
            className="shrink-0 text-[10.5px] font-medium text-danger hover:text-[#fca5a5]"
          >
            Retry
          </button>
        </div>
      ) : null}

      {dockerError ? (
        <section className="rounded-lg border border-warn/20 bg-warn/[0.035] p-4">
          <div className="flex items-start gap-3">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md border border-warn/20 bg-warn/[0.08] text-warn">
              <Terminal className="h-4 w-4" strokeWidth={1.8} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[12px] font-medium text-fg">Docker daemon is unreachable</p>
              <p className="mt-1 break-words font-mono text-[10.5px] leading-5 text-muted">
                {dockerError}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <code className="rounded-md border border-line bg-canvas px-2 py-1 font-mono text-[10px] text-muted">
                  sudo systemctl start docker
                </code>
                <code className="rounded-md border border-line bg-canvas px-2 py-1 font-mono text-[10px] text-muted">
                  sudo usermod -aG docker $USER
                </code>
              </div>
            </div>
          </div>
        </section>
      ) : null}

      <section className="overflow-hidden rounded-lg border border-line bg-panel">
        <div className="panel-header">
          <div className="flex items-center gap-2">
            <Boxes className="h-3.5 w-3.5 text-dim" />
            <h2 className="panel-title">All containers</h2>
            <span className="font-mono text-[10px] text-dim">
              {loading ? "…" : containers.length}
            </span>
          </div>
          <span className="text-[10px] text-dim">polling every 15s</span>
        </div>

        {loading ? (
          <div className="space-y-4 p-4">
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className="flex items-center gap-4">
                <div className="skeleton h-8 w-8" />
                <div className="flex-1 space-y-2">
                  <div className="skeleton h-3 w-44" />
                  <div className="skeleton h-2.5 w-64 max-w-full" />
                </div>
                <div className="skeleton h-6 w-16" />
                <div className="skeleton h-7 w-28" />
              </div>
            ))}
          </div>
        ) : containers.length === 0 ? (
          dockerAvailable === false ? (
            <div className="flex items-center gap-2.5 px-4 py-5">
              <ContainerIcon className="h-4 w-4 shrink-0 text-dim" />
              <p className="text-[11.5px] text-muted">
                Container inventory will appear once Docker is reachable.
              </p>
            </div>
          ) : (
            <div className="p-4">
              <EmptyState
                icon={ContainerIcon}
                title="No containers on this host"
                description="Deploy a project or start a Docker container to see it listed here."
              />
            </div>
          )
        ) : (
          <>
            <div className="divide-y divide-line/60 lg:hidden">
              {containers.map((container) => {
                const isRunning = container.state === "running";

                return (
                  <article key={container.id} className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <span
                          className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-md border ${
                            isRunning
                              ? "border-line bg-raised text-fg"
                              : "border-line bg-canvas text-dim"
                          }`}
                        >
                          <Boxes className="h-3.5 w-3.5" strokeWidth={1.8} />
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="truncate text-[12px] font-medium text-fg">
                              {container.name}
                            </p>
                            {container.managed ? (
                              <span className="rounded border border-accent/15 bg-accent/[0.06] px-1 py-0.5 font-mono text-[9px] leading-none text-accent">
                                managed
                              </span>
                            ) : null}
                          </div>
                          <p className="mt-0.5 font-mono text-[10px] text-dim">
                            {container.shortId}
                            {container.deploymentId ? ` · deploy #${container.deploymentId}` : ""}
                          </p>
                          <p className="mt-0.5 line-clamp-2 break-words text-[10px] text-dim">
                            {container.status}
                          </p>
                        </div>
                      </div>
                      <StatusBadge status={container.state} />
                    </div>

                    <div className="mt-3 rounded-md border border-line/70 bg-white/[0.012] px-2.5 py-2">
                      <p
                        className="truncate font-mono text-[10.5px] text-muted"
                        title={container.image}
                      >
                        {container.image}
                      </p>
                      <div className="mt-1.5">{renderPorts(container)}</div>
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-2">
                      <p className="shrink-0 text-[10px] text-dim">
                        Created {formatShortDate(container.createdAt)}
                      </p>
                      {renderActions(container)}
                    </div>
                  </article>
                );
              })}
            </div>

            <div className="hidden overflow-x-auto lg:block">
            <table className="w-full min-w-[700px] border-collapse text-left">
              <thead>
                <tr className="border-b border-line bg-white/[0.015]">
                  <th className="px-4 py-2.5 table-heading font-medium">Container</th>
                  <th className="px-3 py-2.5 table-heading font-medium">Image</th>
                  <th className="px-3 py-2.5 table-heading font-medium">State</th>
                  <th className="px-3 py-2.5 table-heading font-medium">Ports</th>
                  <th className="hidden px-3 py-2.5 table-heading font-medium lg:table-cell">Created</th>
                  <th className="px-4 py-2.5 table-heading text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {containers.map((container) => {
                  const isRunning = container.state === "running";

                  return (
                    <tr
                      key={container.id}
                      className="border-b border-line/70 transition last:border-b-0 hover:bg-white/[0.018]"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-start gap-2.5">
                          <span
                            className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-md border ${
                              isRunning
                                ? "border-line bg-raised text-fg"
                                : "border-line bg-canvas text-dim"
                            }`}
                          >
                            <Boxes className="h-3.5 w-3.5" strokeWidth={1.8} />
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <p className="max-w-[220px] truncate text-[12px] font-medium text-fg">
                                {container.name}
                              </p>
                              {container.managed ? (
                                <span className="rounded border border-accent/15 bg-accent/[0.06] px-1 py-0.5 font-mono text-[9px] leading-none text-accent">
                                  managed
                                </span>
                              ) : null}
                            </div>
                            <p className="mt-0.5 font-mono text-[10px] text-dim">
                              {container.shortId}
                              {container.deploymentId ? ` · deploy #${container.deploymentId}` : ""}
                            </p>
                            <p className="mt-0.5 max-w-[260px] truncate text-[10px] text-dim">
                              {container.status}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="px-3 py-3">
                        <span
                          className="block max-w-[220px] truncate font-mono text-[10.5px] text-muted"
                          title={container.image}
                        >
                          {container.image}
                        </span>
                      </td>

                      <td className="px-3 py-3">
                        <StatusBadge status={container.state} />
                      </td>

                      <td className="px-3 py-3">
                        {renderPorts(container)}
                      </td>

                      <td className="hidden px-3 py-3 lg:table-cell">
                        <span className="text-[10.5px] text-dim">
                          {formatShortDate(container.createdAt)}
                        </span>
                      </td>

                      <td className="px-4 py-3">
                        <div className="flex justify-end">
                          {renderActions(container)}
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
    </div>
  );
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  Boxes,
  Container as ContainerIcon,
  ExternalLink,
  Loader2,
  Play,
  RefreshCw,
  RotateCw,
  Square,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { api, deployedAppUrl } from "@/lib/api";
import { formatShortDate } from "@/lib/format";
import type { ContainerInfo, ContainersResponse } from "@/lib/types";
import { AnimatedNumber } from "@/components/animated-number";
import EmptyState from "@/components/empty-state";
import StatusBadge from "@/components/status-badge";
import { useSocket } from "@/components/socket-provider";
import { useToast } from "@/components/toast-provider";

type ContainerAction = "start" | "stop" | "restart";

function SummaryTile({
  label,
  value,
  accent,
  loading,
}: {
  label: string;
  value: number;
  accent: string;
  loading: boolean;
}) {
  return (
    <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3">
      <div className="flex items-center justify-between">
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-600">
          {label}
        </p>
        <span className={`h-1.5 w-1.5 rounded-full ${accent}`} />
      </div>
      {loading ? (
        <div className="skeleton mt-2 h-6 w-8" />
      ) : (
        <AnimatedNumber value={value} className="mt-1 block text-xl font-semibold tabular-nums text-zinc-100" />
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
  const dockerError = data?.dockerAvailable === false ? data.error : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <p className="muted-label">Docker engine</p>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.1em] ${
                data?.dockerAvailable
                  ? "border-emerald-500/20 bg-emerald-500/[0.07] text-emerald-300"
                  : "border-rose-500/20 bg-rose-500/[0.07] text-rose-300"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  data?.dockerAvailable ? "bg-emerald-400" : "bg-rose-400"
                }`}
              />
              {data?.dockerAvailable ? "connected" : loading ? "checking" : "unavailable"}
            </span>
          </div>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-zinc-500">
            Every container on this host, including ones created outside DeployDeck. Actions call
            the Docker API over the mounted socket.
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => void loadContainers(true)}
            disabled={refreshing}
            className="btn-secondary h-9 px-3 text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <SummaryTile label="Running" value={running} accent="bg-emerald-400" loading={loading} />
        <SummaryTile label="Stopped" value={stopped} accent="bg-zinc-500" loading={loading} />
        <SummaryTile label="Portal managed" value={managed} accent="bg-sky-400" loading={loading} />
        <SummaryTile label="Total containers" value={containers.length} accent="bg-violet-400" loading={loading} />
      </div>

      <AnimatePresence initial={false}>
        {fetchError ? (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="flex items-center gap-2 rounded-xl border border-rose-500/20 bg-rose-500/[0.05] px-4 py-3">
              <TriangleAlert className="h-4 w-4 shrink-0 text-rose-400" />
              <p className="min-w-0 flex-1 text-xs text-rose-300">{fetchError}</p>
              <button
                type="button"
                onClick={() => void loadContainers(true)}
                className="text-[10px] font-semibold uppercase tracking-wide text-rose-300 hover:text-rose-200"
              >
                Retry
              </button>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {dockerError ? (
        <div className="rounded-xl border border-amber-500/20 bg-amber-500/[0.045] p-4">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-amber-500/20 bg-amber-500/10 text-amber-400">
              <TriangleAlert className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-amber-200">Docker daemon is unreachable</p>
              <p className="mt-1 break-words text-xs leading-5 text-zinc-500">{dockerError}</p>
              <div className="mt-3 rounded-lg border border-white/[0.07] bg-black/30 px-3 py-2 font-mono text-[10px] leading-5 text-zinc-400">
                <p className="text-zinc-600"># verify the daemon and socket permissions</p>
                <p>sudo systemctl start docker</p>
                <p>sudo usermod -aG docker $USER</p>
                <p className="text-zinc-600"># then sign out / in and restart the backend</p>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      <div className="surface-elevated overflow-hidden">
        <div className="panel-heading">
          <div>
            <p className="muted-label">Container inventory</p>
            <h2 className="mt-1 text-sm font-semibold text-zinc-100">
              {loading ? "Loading…" : `${containers.length} container${containers.length === 1 ? "" : "s"}`}
            </h2>
          </div>
          <div className="flex items-center gap-2 text-[10px] text-zinc-600">
            <Activity className="h-3 w-3 text-emerald-500/60" />
            auto-refresh 15s
          </div>
        </div>

        {loading ? (
          <div className="space-y-3 p-5">
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className="flex items-center gap-4">
                <div className="skeleton h-8 w-8 rounded-lg" />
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
          <div className="p-5">
            <EmptyState
              icon={ContainerIcon}
              title="No containers on this host"
              description="Containers created by DeployDeck and any other Docker workload will appear here. Deploy a project to launch your first container."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] border-collapse text-left">
              <thead>
                <tr className="border-b border-white/[0.06] text-[9px] uppercase tracking-[0.16em] text-zinc-600">
                  <th className="px-5 py-3 font-semibold">Container</th>
                  <th className="px-3 py-3 font-semibold">Image</th>
                  <th className="px-3 py-3 font-semibold">State</th>
                  <th className="px-3 py-3 font-semibold">Ports</th>
                  <th className="hidden px-3 py-3 font-semibold lg:table-cell">Created</th>
                  <th className="px-5 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody>
                {containers.map((container, index) => {
                  const isRunning = container.state === "running";
                  const busyPrefix = `${container.id}:`;
                  const busy = Boolean(actionKey?.startsWith(busyPrefix));
                  const appUrl = deployedAppUrl(
                    container.ports.find((port) => port.hostPort)?.hostPort ?? null,
                  );

                  return (
                    <motion.tr
                      key={container.id}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ delay: Math.min(index * 0.025, 0.2) }}
                      className="border-b border-white/[0.04] transition hover:bg-white/[0.02] last:border-b-0"
                    >
                      <td className="px-5 py-3.5">
                        <div className="flex items-start gap-2.5">
                          <span
                            className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                              isRunning
                                ? "border-emerald-500/20 bg-emerald-500/[0.07] text-emerald-400"
                                : "border-white/10 bg-white/[0.025] text-zinc-500"
                            }`}
                          >
                            <Boxes className="h-3.5 w-3.5" />
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <p className="max-w-[220px] truncate font-mono text-[11px] text-zinc-200">
                                {container.name}
                              </p>
                              {container.managed ? (
                                <span className="rounded border border-emerald-500/20 bg-emerald-500/[0.07] px-1 py-0.5 text-[8px] font-semibold uppercase tracking-[0.12em] text-emerald-400">
                                  portal
                                </span>
                              ) : null}
                            </div>
                            <p className="mt-0.5 font-mono text-[9px] text-zinc-600">
                              {container.shortId}
                              {container.deploymentId ? ` · deploy #${container.deploymentId}` : ""}
                            </p>
                            <p className="mt-0.5 max-w-[260px] truncate text-[10px] text-zinc-600">
                              {container.status}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="px-3 py-3.5">
                        <span
                          className="block max-w-[220px] truncate font-mono text-[10px] text-zinc-400"
                          title={container.image}
                        >
                          {container.image}
                        </span>
                      </td>

                      <td className="px-3 py-3.5">
                        <StatusBadge status={container.state} />
                      </td>

                      <td className="px-3 py-3.5">
                        <div className="flex flex-wrap gap-1">
                          {container.ports.length === 0 ? (
                            <span className="font-mono text-[10px] text-zinc-600">none</span>
                          ) : (
                            container.ports.map((port, portIndex) => (
                              <span
                                key={`${port.containerPort}-${port.type}-${portIndex}`}
                                className="code-chip !px-1.5 !py-0.5 !text-[9px]"
                              >
                                {port.hostPort ? (
                                  <>
                                    <span className="text-emerald-400">{port.hostPort}</span>
                                    <span className="text-zinc-700">→</span>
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
                            className="mt-1 inline-flex items-center gap-1 text-[9px] text-emerald-400/80 transition hover:text-emerald-300"
                          >
                            open app <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        ) : null}
                      </td>

                      <td className="hidden px-3 py-3.5 lg:table-cell">
                        <span className="text-[10px] text-zinc-500">
                          {formatShortDate(container.createdAt)}
                        </span>
                      </td>

                      <td className="px-5 py-3.5">
                        <div className="flex justify-end">
                          <AnimatePresence initial={false} mode="wait">
                            {confirmDelete === container.id ? (
                              <motion.div
                                key="confirm"
                                initial={{ opacity: 0, scale: 0.96 }}
                                animate={{ opacity: 1, scale: 1 }}
                                exit={{ opacity: 0, scale: 0.96 }}
                                className="flex items-center gap-1 rounded-lg border border-rose-500/20 bg-rose-500/[0.06] p-1"
                              >
                                <button
                                  type="button"
                                  onClick={() => void removeContainer(container)}
                                  disabled={Boolean(actionKey)}
                                  className="rounded-md px-2 py-1 text-[10px] font-semibold text-rose-300 transition hover:bg-rose-500/10 disabled:opacity-50"
                                >
                                  {actionKey === `${container.id}:delete` ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : (
                                    "Force delete"
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDelete(null)}
                                  className="rounded-md px-1.5 py-1 text-[10px] text-zinc-400 transition hover:bg-white/5"
                                >
                                  Cancel
                                </button>
                              </motion.div>
                            ) : (
                              <motion.div
                                key="actions"
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                className="flex items-center gap-1"
                              >
                                <button
                                  type="button"
                                  onClick={() => void runAction(container, "start")}
                                  disabled={busy || isRunning}
                                  className="icon-button h-7 w-7 hover:border-emerald-500/25 hover:text-emerald-400"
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
                                  className="icon-button h-7 w-7 hover:border-amber-500/25 hover:text-amber-400"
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
                                  className="icon-button h-7 w-7 hover:border-sky-500/25 hover:text-sky-400"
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
                                  className="icon-button h-7 w-7 hover:border-rose-500/25 hover:text-rose-400"
                                  title="Delete container"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </motion.div>
                            )}
                          </AnimatePresence>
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
    </div>
  );
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowDownToLine,
  Check,
  Copy,
  Download,
  Loader2,
  RefreshCw,
  ScrollText,
  Terminal,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import { formatDateTime, durationBetween, shortSha } from "@/lib/format";
import type { Deployment, DeploymentLogEvent, LogLevel } from "@/lib/types";
import StatusBadge from "./status-badge";
import { Modal } from "./modal";
import { useSocket } from "./socket-provider";

interface DisplayLine {
  text: string;
  level?: LogLevel;
}

function inferLevel(text: string): LogLevel | undefined {
  const lower = text.toLowerCase();
  if (/\b(error|failed|fatal|exception|denied|cannot|❌)\b/i.test(lower)) return "error";
  if (/\b(success|successful|successfully|passed|✅)\b/i.test(lower)) return "success";
  if (/\b(warn|warning|deprecated)\b/i.test(lower)) return "warning";
  return undefined;
}

function lineColor(line: DisplayLine): string {
  const level = line.level || inferLevel(line.text);
  const text = line.text;

  if (level === "error") return "text-rose-400";
  if (level === "success") return "text-emerald-300";
  if (level === "warning") return "text-amber-300";
  if (/\b(error|failed|fatal|exception|❌)\b/i.test(text)) return "text-rose-400";
  if (/\b(success|successfully|tests passed|✅)\b/i.test(text)) return "text-emerald-300";
  if (/\b(warn|warning|deprecated)\b/i.test(text)) return "text-amber-300";
  if (/\[(?:docker|pipeline)\]/i.test(text) || /\s(?:==>|\$)\s/.test(text)) {
    return "text-sky-300";
  }
  if (level === "stderr") return "text-zinc-500";
  return "text-zinc-400";
}

function parseSavedLogs(raw: string): DisplayLine[] {
  return raw
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .map((text) => ({ text, level: inferLevel(text) }));
}

function removeOverlap(base: DisplayLine[], pending: DeploymentLogEvent[]): DeploymentLogEvent[] {
  const max = Math.min(base.length, pending.length);
  for (let size = max; size > 0; size -= 1) {
    let matches = true;
    for (let index = 0; index < size; index += 1) {
      if (base[base.length - size + index]?.text !== pending[index]?.line) {
        matches = false;
        break;
      }
    }
    if (matches) return pending.slice(size);
  }
  return pending;
}

export default function LogViewerModal({
  deployment,
  onClose,
}: {
  deployment: Deployment | null;
  onClose: () => void;
}) {
  const { socket } = useSocket();
  const [displayDeployment, setDisplayDeployment] = useState<Deployment | null>(deployment);
  const [lines, setLines] = useState<DisplayLine[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [autoScroll, setAutoScroll] = useState(true);
  const [copied, setCopied] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);

  const open = deployment !== null;
  // Prefer the live copy for the deployment that is currently open. The prop
  // can be a stale object captured when the modal was opened.
  const shown =
    displayDeployment && deployment && displayDeployment.id === deployment.id
      ? displayDeployment
      : deployment ?? displayDeployment;

  useEffect(() => {
    if (deployment) setDisplayDeployment(deployment);
  }, [deployment]);

  useEffect(() => {
    if (!deployment) return;

    const deploymentId = deployment.id;
    let cancelled = false;
    let initialLoaded = false;
    const pending: DeploymentLogEvent[] = [];

    setLines([]);
    setLoading(true);
    setLoadError(null);
    setAutoScroll(true);
    setDisplayDeployment(deployment);

    const appendLine = (event: DeploymentLogEvent) => {
      setLines((current) => [...current, { text: event.line, level: event.level }]);
    };

    const onLog = (event: DeploymentLogEvent) => {
      if (event.deploymentId !== deploymentId) return;
      if (!initialLoaded) {
        pending.push(event);
      } else {
        appendLine(event);
      }
    };

    const onDeploymentUpdate = (updated: Deployment) => {
      if (updated.id !== deploymentId) return;
      setDisplayDeployment((current) => (current?.id === updated.id ? updated : current));
    };

    socket?.on("deployment:log", onLog);
    socket?.on("deployment:update", onDeploymentUpdate);

    api
      .getDeploymentLogs(deploymentId)
      .then((response) => {
        if (cancelled) return;
        const base = parseSavedLogs(response.logs);
        setLines(base);
        setDisplayDeployment(response.deployment);
        initialLoaded = true;

        const remaining = removeOverlap(base, pending);
        if (remaining.length > 0) {
          setLines((current) => [
            ...current,
            ...remaining.map((event) => ({ text: event.line, level: event.level })),
          ]);
        }
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        initialLoaded = true;
        setLoadError(error instanceof Error ? error.message : "Could not load the saved log.");
        if (pending.length > 0) {
          setLines(pending.map((event) => ({ text: event.line, level: event.level })));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      socket?.off("deployment:log", onLog);
      socket?.off("deployment:update", onDeploymentUpdate);
    };
    // The deployment id is the identity of a log stream. The object itself
    // changes on every status update, so intentionally exclude it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deployment?.id, socket, reloadTick]);

  useEffect(() => {
    if (!autoScroll) return;
    const element = scrollRef.current;
    if (!element) return;
    element.scrollTop = element.scrollHeight;
  }, [lines, autoScroll, loading]);

  const handleScroll = () => {
    const element = scrollRef.current;
    if (!element) return;
    const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
    setAutoScroll(distance < 56);
  };

  const scrollToBottom = () => {
    const element = scrollRef.current;
    if (!element) return;
    element.scrollTo({ top: element.scrollHeight, behavior: "smooth" });
    setAutoScroll(true);
  };

  const copyLogs = useCallback(async () => {
    const text = lines.map((line) => line.text).join("\n");
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1_800);
  }, [lines]);

  const downloadLogs = () => {
    if (!shown) return;
    const blob = new Blob([lines.map((line) => line.text).join("\n")], {
      type: "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `deploy-${shown.id}.log`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const isLive = shown?.status === "queued" || shown?.status === "running";

  return (
    <Modal
      open={open}
      onClose={onClose}
      labelledBy="deployment-log-title"
      className="max-w-5xl overflow-hidden rounded-2xl border border-white/10 bg-[#0b0b0e] shadow-panel"
      closeOnBackdrop
    >
      <div className="flex max-h-[88vh] min-h-[55vh] flex-col">
        <div className="flex items-center gap-3 border-b border-white/[0.07] bg-white/[0.02] px-4 py-3">
          <div className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-500/80" />
            <span className="h-2.5 w-2.5 rounded-full bg-amber-500/80" />
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500/80" />
          </div>
          <div className="mx-2 h-4 w-px bg-white/10" />
          <Terminal className="h-4 w-4 text-emerald-400" />
          <div className="min-w-0 flex-1">
            <h2 id="deployment-log-title" className="truncate text-sm font-semibold text-zinc-100">
              {shown ? `${shown.projectName} · deploy-${shown.id}.log` : "Build logs"}
            </h2>
            <p className="truncate text-[10px] font-mono text-zinc-600">
              {shown?.image || "deployment output"}
            </p>
          </div>
          {shown ? <StatusBadge status={shown.status} /> : null}
          <button
            type="button"
            onClick={onClose}
            className="icon-button ml-1 h-8 w-8"
            aria-label="Close logs"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {shown ? (
          <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.05] px-4 py-2.5">
            <span className="code-chip">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />#{shown.id}
            </span>
            <span className="code-chip">
              <GitBranchIcon /> {shown.branch}
            </span>
            <span className="code-chip">
              <span className="text-zinc-500">commit</span> {shortSha(shown.commitSha)}
            </span>
            {shown.startedAt ? (
              <span className="hidden font-mono text-[10px] text-zinc-600 sm:inline">
                {formatDateTime(shown.createdAt)} · {durationBetween(shown.startedAt, shown.finishedAt)}
              </span>
            ) : null}
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={() => setReloadTick((tick) => tick + 1)}
                className="btn-ghost h-8 px-2 text-[11px]"
                title="Reload saved logs"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                Reload
              </button>
              <button
                type="button"
                onClick={downloadLogs}
                className="btn-ghost h-8 px-2 text-[11px]"
                title="Download log file"
              >
                <Download className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Download</span>
              </button>
              <button
                type="button"
                onClick={copyLogs}
                disabled={lines.length === 0}
                className="btn-secondary h-8 px-2.5 text-[11px]"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
          </div>
        ) : null}

        {shown?.error ? (
          <div className="border-b border-rose-500/20 bg-rose-500/[0.06] px-4 py-2.5">
            <p className="flex items-start gap-2 text-xs leading-5 text-rose-300">
              <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-400" />
              <span className="break-words">{shown.error}</span>
            </p>
          </div>
        ) : null}

        {loadError ? (
          <div className="flex items-center gap-2 border-b border-amber-500/20 bg-amber-500/[0.06] px-4 py-2.5">
            <p className="min-w-0 flex-1 truncate text-[11px] text-amber-300">{loadError}</p>
            <button
              type="button"
              onClick={() => setReloadTick((tick) => tick + 1)}
              className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-amber-300 hover:text-amber-200"
            >
              Retry
            </button>
          </div>
        ) : null}

        <div className="relative min-h-0 flex-1">
          <div
            ref={scrollRef}
            onScroll={handleScroll}
            className="terminal-scroll h-[min(56vh,560px)] overflow-y-auto py-3"
          >
            {loading && lines.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-zinc-600">
                <Loader2 className="h-5 w-5 animate-spin text-emerald-500/70" />
                <p className="font-mono text-[11px]">Loading build output…</p>
              </div>
            ) : lines.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-white/[0.025] text-zinc-600">
                  <ScrollText className="h-5 w-5" />
                </span>
                <p className="font-mono text-xs text-zinc-500">
                  {isLive ? "Waiting for pipeline output" : "This deployment has no saved output"}
                  {isLive ? <span className="ml-1 inline-block h-3 w-1.5 animate-pulse bg-emerald-400/80 align-middle" /> : null}
                </p>
              </div>
            ) : (
              <div className="min-w-0">
                {lines.map((line, index) => (
                  <div
                    key={`${index}-${line.text.slice(0, 24)}`}
                    className="group flex gap-3 px-3 hover:bg-white/[0.025] sm:px-4"
                  >
                    <span className="w-8 shrink-0 select-none pt-0.5 text-right font-mono text-[10px] leading-[1.55] text-zinc-700 group-hover:text-zinc-600">
                      {index + 1}
                    </span>
                    <span className={`log-line min-w-0 flex-1 ${lineColor(line)}`}>{line.text}</span>
                  </div>
                ))}
                {!autoScroll ? (
                  <div className="sticky bottom-3 flex justify-end px-4">
                    <button
                      type="button"
                      onClick={scrollToBottom}
                      className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/20 bg-[#0b0b0e]/95 px-3 py-1.5 text-[10px] font-medium text-sky-300 shadow-lg backdrop-blur transition hover:border-sky-400/40"
                    >
                      <ArrowDownToLine className="h-3 w-3" />
                      Jump to latest
                    </button>
                  </div>
                ) : null}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-white/[0.06] bg-white/[0.015] px-4 py-2">
            <div className="flex items-center gap-3 text-[10px] font-mono text-zinc-600">
              <span>{lines.length.toLocaleString()} lines</span>
              {isLive ? (
                <span className="inline-flex items-center gap-1.5 text-sky-400">
                  <span className="relative flex h-1.5 w-1.5">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-sky-400 opacity-60" />
                    <span className="relative h-1.5 w-1.5 rounded-full bg-sky-400" />
                  </span>
                  streaming live
                </span>
              ) : (
                <span>stream complete</span>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setAutoScroll((current) => !current);
                if (!autoScroll) {
                  window.setTimeout(scrollToBottom, 30);
                }
              }}
              className="inline-flex items-center gap-2 text-[10px] font-medium text-zinc-500 transition hover:text-zinc-300"
            >
              <span
                className={`relative h-3.5 w-6 rounded-full transition ${
                  autoScroll ? "bg-emerald-500/70" : "bg-zinc-700"
                }`}
              >
                <motion.span
                  className="absolute top-0.5 h-2.5 w-2.5 rounded-full bg-zinc-100"
                  animate={{ left: autoScroll ? 12 : 2 }}
                  transition={{ type: "spring", stiffness: 450, damping: 30 }}
                />
              </span>
              Auto-scroll {autoScroll ? "on" : "off"}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

function GitBranchIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" className="h-3 w-3" aria-hidden="true">
      <path
        d="M6 3v12a3 3 0 0 0 3 3h6"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <circle cx="6" cy="3" r="2" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="15" cy="18" r="2" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="6" cy="18" r="2" stroke="currentColor" strokeWidth="1.8" />
      <path d="M18 9h-6v3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

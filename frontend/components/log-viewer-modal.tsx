"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowDownToLine,
  Check,
  Copy,
  Download,
  GitBranch,
  Loader2,
  RefreshCw,
  ScrollText,
  Search,
  Terminal,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import { formatDateTime, durationBetween, shortSha } from "@/lib/format";
import type { Deployment, DeploymentLogEvent, LogLevel } from "@/lib/types";
import StatusBadge from "./status-badge";
import { SlideOverDrawer } from "./slide-over-drawer";
import { useSocket } from "./socket-provider";
import { useToast } from "./toast-provider";

interface DisplayLine {
  text: string;
  level?: LogLevel;
}

function inferLevel(text: string): LogLevel | undefined {
  if (/\b(error|failed|fatal|exception|denied|cannot)\b/i.test(text)) return "error";
  if (/\b(success|successful|successfully|passed|ready|listening|200)\b/i.test(text)) {
    return "success";
  }
  if (/\b(warn|warning|deprecated)\b/i.test(text)) return "warning";
  return undefined;
}

function lineColor(line: DisplayLine): string {
  const level = line.level || inferLevel(line.text);
  if (level === "error") return "text-[#ef4444]";
  if (level === "success") return "text-[#22c55e]";
  if (level === "warning") return "text-[#eab308]";
  if (/\[(?:docker|pipeline)\]/i.test(line.text) || /\s(?:==>|\$)\s/.test(line.text)) {
    return "text-[#fafafa]";
  }
  if (level === "stderr") return "text-[#71717a]";
  return "text-[#d4d4d8]";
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
  const { pushToast } = useToast();
  const [displayDeployment, setDisplayDeployment] = useState<Deployment | null>(deployment);
  const [logMode, setLogMode] = useState<"build" | "runtime">("build");
  const [lines, setLines] = useState<DisplayLine[]>([]);
  const [runtimeLines, setRuntimeLines] = useState<DisplayLine[]>([]);
  const [loading, setLoading] = useState(false);
  const [runtimeLoading, setRuntimeLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [autoScroll, setAutoScroll] = useState(true);
  const [copied, setCopied] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);

  const open = deployment !== null;
  const shown =
    displayDeployment && deployment && displayDeployment.id === deployment.id
      ? displayDeployment
      : deployment ?? displayDeployment;

  useEffect(() => {
    if (deployment) {
      setDisplayDeployment(deployment);
      setLogMode("build");
      setRuntimeLines([]);
      setRuntimeError(null);
    }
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
    // The deployment id is the identity of a log stream.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deployment?.id, socket, reloadTick]);

  useEffect(() => {
    if (!shown?.projectId || logMode !== "runtime") return;
    let cancelled = false;
    setRuntimeLoading(true);
    setRuntimeError(null);

    api
      .getProjectRuntimeLogs(shown.projectId, 200)
      .then((res) => {
        if (cancelled) return;
        if (res.error && !res.logs) {
          setRuntimeError(res.error);
          setRuntimeLines([]);
        } else {
          setRuntimeLines(parseSavedLogs(res.logs || ""));
          if (res.error) setRuntimeError(res.error);
        }
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setRuntimeError(error instanceof Error ? error.message : "Could not load runtime logs.");
      })
      .finally(() => {
        if (!cancelled) setRuntimeLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [shown?.projectId, logMode, reloadTick]);

  const activeLines = logMode === "build" ? lines : runtimeLines;
  const activeLoading = logMode === "build" ? loading : runtimeLoading;
  const activeError = logMode === "build" ? loadError : runtimeError;

  useEffect(() => {
    if (!autoScroll) return;
    const element = scrollRef.current;
    if (!element) return;
    element.scrollTop = element.scrollHeight;
  }, [activeLines, autoScroll, activeLoading]);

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
    const text = activeLines.map((line) => line.text).join("\n");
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
    pushToast({
      type: "success",
      title: "Copied",
      message: `${activeLines.length} log line${activeLines.length === 1 ? "" : "s"} copied.`,
    });
    window.setTimeout(() => setCopied(false), 1_800);
  }, [activeLines, pushToast]);

  const downloadLogs = () => {
    if (!shown) return;
    const blob = new Blob([activeLines.map((line) => line.text).join("\n")], {
      type: "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download =
      logMode === "build" ? `deploy-${shown.id}.log` : `runtime-project-${shown.projectId}.log`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const isLive = logMode === "build" && (shown?.status === "queued" || shown?.status === "running");
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const visibleLines = activeLines
    .map((line, index) => ({ line, lineNumber: index + 1 }))
    .filter(({ line }) => {
      if (errorsOnly) {
        const level = line.level || inferLevel(line.text);
        if (level !== "error") return false;
      }
      if (normalizedQuery) {
        return line.text.toLowerCase().includes(normalizedQuery);
      }
      return true;
    });

  return (
    <SlideOverDrawer
      open={open}
      onClose={onClose}
      labelledBy="deployment-log-title"
      className="max-w-4xl"
      closeOnBackdrop
    >
      <div className="flex h-full flex-col">
        <div className="flex items-center gap-3 border-b border-line bg-chrome px-4 py-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-md border border-line bg-raised text-muted">
            <Terminal className="h-4 w-4" strokeWidth={1.75} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h2
                id="deployment-log-title"
                className="truncate text-[14px] font-semibold tracking-tight text-fg"
              >
                {shown ? shown.projectName : "Build logs"}
              </h2>
              {shown ? (
                <span className="font-mono text-[11px] tabular-nums text-dim">#{shown.id}</span>
              ) : null}
            </div>
            <p className="mt-0.5 truncate font-mono text-[11px] text-dim">
              {shown?.image || "deployment output"}
            </p>
          </div>
          {shown ? (
            <div className="inline-flex rounded-md border border-line bg-canvas p-0.5">
              <button
                type="button"
                onClick={() => setLogMode("build")}
                className={`rounded px-2.5 py-1 text-[11.5px] font-medium transition-colors duration-150 ${
                  logMode === "build"
                    ? "bg-raised text-fg"
                    : "text-dim hover:text-muted"
                }`}
              >
                Build Logs
              </button>
              <button
                type="button"
                onClick={() => setLogMode("runtime")}
                className={`rounded px-2.5 py-1 text-[11.5px] font-medium transition-colors duration-150 ${
                  logMode === "runtime"
                    ? "bg-raised text-fg"
                    : "text-dim hover:text-muted"
                }`}
              >
                Runtime Logs
              </button>
            </div>
          ) : null}
          {shown ? <StatusBadge status={shown.status} /> : null}
          <button
            type="button"
            onClick={onClose}
            className="icon-btn ml-1 h-8 w-8 border-transparent bg-transparent"
            aria-label="Close logs"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        {shown ? (
          <div className="flex flex-wrap items-center gap-2 border-b border-line bg-panel px-4 py-2.5">
            <span className="chip">
              <GitBranch className="h-3 w-3" strokeWidth={1.75} />
              {shown.branch}
            </span>
            <span className="chip tabular-nums">
              <span className="text-dim">commit</span>
              {shortSha(shown.commitSha)}
            </span>
            <span className="chip tabular-nums">
              <span className="text-dim">duration</span>
              {durationBetween(shown.startedAt, shown.finishedAt)}
            </span>
            {shown.createdAt ? (
              <span className="hidden font-mono text-[11px] tabular-nums text-dim sm:inline">
                {formatDateTime(shown.createdAt)}
              </span>
            ) : null}
            <div className="ml-auto flex flex-wrap items-center gap-1.5">
              <div className="relative w-44 sm:w-56">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-dim"
                  strokeWidth={1.75}
                />
                <input
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="Filter logs"
                  aria-label="Filter build logs"
                  className="input-field h-8 pl-8 text-[12px]"
                />
              </div>
              <button
                type="button"
                onClick={() => setErrorsOnly((prev) => !prev)}
                aria-pressed={errorsOnly}
                className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-[11.5px] font-medium transition-colors duration-150 ${
                  errorsOnly
                    ? "border-danger/40 bg-danger/15 text-danger"
                    : "border-line bg-raised text-muted hover:border-line-strong hover:text-fg"
                }`}
                title="Show errors only"
              >
                <AlertCircle className="h-3.5 w-3.5" strokeWidth={1.75} />
                Errors Only
              </button>
              <button
                type="button"
                onClick={() => setReloadTick((tick) => tick + 1)}
                className="btn-ghost h-8 px-2.5 text-[11.5px]"
                title="Reload logs"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${activeLoading ? "animate-spin" : ""}`}
                  strokeWidth={1.75}
                />
                <span className="hidden sm:inline">Reload</span>
              </button>
              <button
                type="button"
                onClick={downloadLogs}
                className="btn-ghost h-8 px-2.5 text-[11.5px]"
                title="Download log file"
              >
                <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span className="hidden sm:inline">Download</span>
              </button>
              <button
                type="button"
                onClick={() => void copyLogs()}
                disabled={activeLines.length === 0}
                className="btn-secondary h-8 px-3 text-[11.5px]"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-[#22c55e]" strokeWidth={1.75} />
                ) : (
                  <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                )}
                {copied ? "Copied" : "Copy Logs"}
              </button>
            </div>
          </div>
        ) : null}

        {shown?.error ? (
          <div className="border-b border-danger/20 bg-danger/[0.06] px-4 py-2">
            <p className="flex items-start gap-2 text-[11.5px] leading-5 text-danger/90">
              <span className="shrink-0 font-medium">Pipeline error</span>
              <span className="break-words text-muted">{shown.error}</span>
            </p>
          </div>
        ) : null}

        {activeError ? (
          <div className="flex items-center gap-2 border-b border-warn/20 bg-warn/[0.05] px-4 py-2">
            <p className="min-w-0 flex-1 truncate text-[11.5px] text-warn">{activeError}</p>
            <button
              type="button"
              onClick={() => setReloadTick((tick) => tick + 1)}
              className="shrink-0 text-[11px] font-medium text-warn hover:underline"
            >
              Retry
            </button>
          </div>
        ) : null}

        <div className="flex min-h-0 flex-1 flex-col">
          <div
            ref={scrollRef}
            onScroll={handleScroll}
            className="relative min-h-0 flex-1 overflow-y-auto bg-[#050507] py-2.5"
          >
            {activeLoading && activeLines.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-dim">
                <Loader2 className="h-5 w-5 animate-spin text-fg" strokeWidth={1.75} />
                <p className="text-[12px]">
                  {logMode === "build" ? "Loading build output…" : "Loading runtime container logs…"}
                </p>
              </div>
            ) : visibleLines.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
                <span className="grid h-10 w-10 place-items-center rounded-md border border-line bg-raised text-dim">
                  <ScrollText className="h-4 w-4" strokeWidth={1.75} />
                </span>
                <p className="text-[12px] text-muted">
                  {activeLines.length === 0
                    ? logMode === "runtime"
                      ? "No runtime container logs available"
                      : isLive
                      ? "Waiting for pipeline output…"
                      : "This deployment has no saved output"
                    : "No log lines match the filter"}
                </p>
              </div>
            ) : (
              <div className="min-w-0">
                {visibleLines.map(({ line, lineNumber }) => (
                  <div
                    key={`${lineNumber}-${line.text.slice(0, 24)}`}
                    className="group flex gap-3 px-3 hover:bg-white/[0.025] sm:px-4"
                  >
                    <span className="w-9 shrink-0 select-none pt-0.5 text-right font-mono text-[11px] leading-[1.6] tabular-nums text-[#71717a] group-hover:text-muted">
                      {lineNumber}
                    </span>
                    <span className={`log-line min-w-0 flex-1 ${lineColor(line)}`}>{line.text}</span>
                  </div>
                ))}
                {!autoScroll ? (
                  <div className="sticky bottom-3 flex justify-end px-4">
                    <button
                      type="button"
                      onClick={scrollToBottom}
                      className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-panel px-2.5 py-1.5 text-[11px] font-medium text-fg transition-colors duration-150 hover:bg-raised"
                    >
                      <ArrowDownToLine className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Jump to Bottom
                    </button>
                  </div>
                ) : null}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-line bg-chrome px-4 py-2">
            <div className="flex items-center gap-3 text-[11px] text-dim">
              <span className="font-mono tabular-nums">{activeLines.length.toLocaleString()} lines</span>
              <span className="text-line-strong">·</span>
              {isLive ? (
                <span className="inline-flex items-center gap-1.5 text-[#eab308]">
                  <span className="h-1.5 w-1.5 animate-soft-pulse motion-reduce:animate-none rounded-full bg-[#eab308]" />
                  Streaming
                </span>
              ) : (
                <span>End of output</span>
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
              className="inline-flex items-center gap-2 text-[11px] font-medium text-muted transition-colors duration-150 hover:text-fg"
              aria-pressed={autoScroll}
            >
              <span
                className={`relative h-4 w-7 rounded-full border transition-colors duration-150 ${
                  autoScroll ? "border-[#fafafa]/40 bg-[#fafafa]/20" : "border-line-strong bg-raised"
                }`}
              >
                <span
                  className={`absolute top-[3px] h-2 w-2 rounded-full transition-[left] duration-150 ${
                    autoScroll ? "left-[15px] bg-[#fafafa]" : "left-[3px] bg-dim"
                  }`}
                />
              </span>
              Auto-scroll
            </button>
          </div>
        </div>
      </div>
    </SlideOverDrawer>
  );
}

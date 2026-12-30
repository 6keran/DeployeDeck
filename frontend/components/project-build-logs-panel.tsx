"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowDownToLine,
  Check,
  Copy,
  Download,
  Loader2,
  RefreshCw,
  Search,
  Terminal,
} from "lucide-react";
import { api } from "@/lib/api";
import { durationBetween, shortSha } from "@/lib/format";
import type { Deployment, DeploymentLogEvent, LogLevel } from "@/lib/types";
import { useSocket } from "./socket-provider";
import StatusBadge from "./status-badge";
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

export default function ProjectBuildLogsPanel({
  deployment,
}: {
  deployment: Deployment | null;
}) {
  const { socket } = useSocket();
  const { pushToast } = useToast();
  const [liveDeployment, setLiveDeployment] = useState<Deployment | null>(deployment);
  const [lines, setLines] = useState<DisplayLine[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const [copied, setCopied] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setLiveDeployment(deployment);
  }, [deployment]);

  useEffect(() => {
    if (!deployment) {
      setLines([]);
      setLoadError(null);
      return;
    }

    const deploymentId = deployment.id;
    let cancelled = false;
    let initialLoaded = false;
    const pending: DeploymentLogEvent[] = [];

    setLoading(true);
    setLoadError(null);
    setLines([]);

    const onLog = (event: DeploymentLogEvent) => {
      if (event.deploymentId !== deploymentId) return;
      const item: DisplayLine = { text: event.line, level: event.level };
      if (!initialLoaded) {
        pending.push(event);
        return;
      }
      setLines((current) => [...current, item]);
    };

    const onUpdate = (updated: Deployment) => {
      if (updated.id === deploymentId) {
        setLiveDeployment(updated);
      }
    };

    socket?.emit("deployment:subscribe", deploymentId);
    socket?.on("deployment:log", onLog);
    socket?.on("deployment:update", onUpdate);

    api
      .getDeploymentLogs(deploymentId)
      .then((response) => {
        if (cancelled) return;
        const base = parseSavedLogs(response.logs);
        const remainder = removeOverlap(base, pending).map((e) => ({
          text: e.line,
          level: e.level,
        }));
        setLines([...base, ...remainder]);
        setLiveDeployment(response.deployment);
      })
      .catch((error) => {
        if (cancelled) return;
        setLoadError(error instanceof Error ? error.message : "Could not load deployment logs.");
      })
      .finally(() => {
        initialLoaded = true;
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      socket?.emit("deployment:unsubscribe", deploymentId);
      socket?.off("deployment:log", onLog);
      socket?.off("deployment:update", onUpdate);
    };
  }, [deployment?.id, socket, reloadTick]);

  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, []);

  const filteredLines = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return lines.filter((line) => {
      if (errorsOnly && (line.level || inferLevel(line.text)) !== "error") return false;
      if (q && !line.text.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [lines, searchQuery, errorsOnly]);

  useEffect(() => {
    if (!autoScroll) return;
    scrollToBottom();
  }, [filteredLines, autoScroll, scrollToBottom]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom > 48 && autoScroll) {
      setAutoScroll(false);
    } else if (distanceFromBottom < 12 && !autoScroll) {
      setAutoScroll(true);
    }
  };

  const copyAll = async () => {
    if (filteredLines.length === 0) return;
    const text = filteredLines.map((item) => item.text).join("\n");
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
    pushToast({ type: "success", title: "Copied", message: "Build logs copied to clipboard." });
    window.setTimeout(() => setCopied(false), 1_600);
  };

  const downloadLog = () => {
    if (!liveDeployment || lines.length === 0) return;
    const blob = new Blob([lines.map((l) => l.text).join("\n")], {
      type: "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `deploy-${liveDeployment.id}.log`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const active = liveDeployment ?? deployment;
  const activeIsBuilding = active?.status === "running" || active?.status === "queued";

  return (
    <section className="panel overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-chrome px-4 py-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <Terminal className="h-4 w-4 text-dim" strokeWidth={1.75} />
          {active ? (
            <>
              <span className="font-mono text-[12.5px] font-semibold text-fg tabular-nums">
                Build #{active.id}
              </span>
              <StatusBadge status={active.status} />
              <span className="font-mono text-[11px] text-dim">
                {active.branch} · {shortSha(active.commitSha)} ·{" "}
                {durationBetween(active.startedAt, active.finishedAt)}
              </span>
            </>
          ) : (
            <span className="text-[12.5px] font-medium text-muted">
              Select a deployment below or trigger a build to inspect logs
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-44 sm:w-52">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-dim"
              strokeWidth={1.75}
            />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search logs..."
              aria-label="Search build logs"
              className="input-field h-7 pl-7 text-[11px]"
              autoComplete="off"
              spellCheck={false}
            />
          </div>

          <button
            type="button"
            onClick={() => setErrorsOnly((prev) => !prev)}
            aria-pressed={errorsOnly}
            className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors duration-150 ${
              errorsOnly
                ? "border-[#ef4444]/40 bg-[#ef4444]/15 text-[#ef4444]"
                : "border-line bg-raised text-muted hover:text-fg"
            }`}
          >
            <AlertCircle className="h-3 w-3" strokeWidth={1.75} />
            Errors Only
          </button>

          <button
            type="button"
            onClick={() => void copyAll()}
            disabled={filteredLines.length === 0}
            className="btn-secondary h-7 px-2.5 text-[11px]"
          >
            {copied ? (
              <Check className="h-3 w-3 text-[#22c55e]" strokeWidth={1.75} />
            ) : (
              <Copy className="h-3 w-3" strokeWidth={1.75} />
            )}
            {copied ? "Copied" : "Copy Logs"}
          </button>

          <button
            type="button"
            onClick={downloadLog}
            disabled={lines.length === 0}
            className="btn-ghost h-7 px-2 text-[11px]"
            title="Download .log file"
          >
            <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>

          {active ? (
            <button
              type="button"
              onClick={() => setReloadTick((n) => n + 1)}
              className="btn-ghost h-7 px-2 text-[11px]"
              title="Reload logs"
            >
              <RefreshCw
                className={`h-3 w-3 ${loading ? "animate-spin" : ""}`}
                strokeWidth={1.75}
              />
            </button>
          ) : null}
        </div>
      </div>

      {loadError ? (
        <div className="border-b border-danger/20 bg-danger/[0.06] px-4 py-2 text-[11.5px] text-danger/90">
          {loadError}
        </div>
      ) : null}

      <div className="relative">
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="h-[380px] overflow-y-auto bg-[#050507] p-3 font-mono text-[12.5px] leading-[1.6]"
        >
          {!active ? (
            <div className="flex h-full items-center justify-center text-[12px] text-dim">
              No deployment selected yet. Trigger a deployment to watch live build output here.
            </div>
          ) : loading && lines.length === 0 ? (
            <div className="flex h-full items-center justify-center gap-2 text-dim">
              <Loader2 className="h-4 w-4 animate-spin text-fg" strokeWidth={1.75} />
              <span>Loading build logs…</span>
            </div>
          ) : filteredLines.length === 0 ? (
            <div className="flex h-full items-center justify-center text-[12px] text-dim">
              {lines.length === 0
                ? activeIsBuilding
                  ? "Waiting for first build log line…"
                  : "No build output was recorded for this deployment."
                : "No lines match the current filter."}
            </div>
          ) : (
            filteredLines.map((line, index) => (
              <div key={`${index}-${line.text.slice(0, 16)}`} className="flex gap-3 px-1 hover:bg-white/[0.025]">
                <span className="w-8 shrink-0 select-none text-right text-[11px] tabular-nums text-[#71717a]">
                  {index + 1}
                </span>
                <span className={`min-w-0 flex-1 whitespace-pre-wrap break-words ${lineColor(line)}`}>
                  {line.text}
                </span>
              </div>
            ))
          )}
        </div>

        {!autoScroll && filteredLines.length > 0 ? (
          <button
            type="button"
            onClick={() => {
              setAutoScroll(true);
              scrollToBottom();
            }}
            className="absolute bottom-3 right-4 inline-flex h-7 items-center gap-1.5 rounded-md border border-line-strong bg-[#18181b] px-2.5 text-[11px] font-medium text-fg transition-colors duration-150 hover:bg-[#27272a]"
          >
            <ArrowDownToLine className="h-3 w-3" strokeWidth={1.75} />
            Jump to Bottom
          </button>
        ) : null}
      </div>

      <div className="flex items-center justify-between border-t border-line bg-chrome px-4 py-2 text-[11px] text-dim">
        <span className="font-mono tabular-nums">
          {filteredLines.length} / {lines.length} lines
        </span>
        <label className="inline-flex cursor-pointer items-center gap-2 text-muted">
          <input
            type="checkbox"
            checked={autoScroll}
            onChange={(e) => {
              setAutoScroll(e.target.checked);
              if (e.target.checked) scrollToBottom();
            }}
            className="accent-[#fafafa]"
          />
          Auto-scroll
        </label>
      </div>
    </section>
  );
}

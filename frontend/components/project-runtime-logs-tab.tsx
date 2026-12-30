"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, Loader2, Radio, RefreshCw, Search, Terminal } from "lucide-react";
import { api, getApiAuthToken } from "@/lib/api";

function lineTone(line: string): string {
  if (/\b(error|err|fatal|exception|unhandled|failed)\b/i.test(line)) return "text-[#ef4444]";
  if (/\b(warn|warning|deprecated)\b/i.test(line)) return "text-[#eab308]";
  if (/\b(listening|ready|started|connected|healthy|200)\b/i.test(line)) return "text-[#22c55e]";
  return "text-[#d4d4d8]";
}

export default function ProjectRuntimeLogsTab({ projectId }: { projectId: number }) {
  const [rawLogs, setRawLogs] = useState("");
  const [containerId, setContainerId] = useState<string | null>(null);
  const [containerState, setContainerState] = useState<string | null>(null);
  const [exists, setExists] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [liveTail, setLiveTail] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const [search, setSearch] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  const fetchSnapshot = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getProjectRuntimeLogs(projectId, 200);
      setRawLogs(res.logs);
      setContainerId(res.containerId);
      setContainerState(res.containerState);
      setExists(res.exists);
      if (res.error) setError(res.error);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load runtime logs.");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void fetchSnapshot();
  }, [fetchSnapshot]);

  useEffect(() => {
    if (!liveTail || !exists) return;

    const url = api.getProjectRuntimeLogsStreamUrl(projectId, 100);
    const controller = new AbortController();
    let initialized = false;

    const consume = async () => {
      try {
        const token = getApiAuthToken();
        const response = await fetch(url, {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          credentials: "omit",
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok || !response.body) {
          setLiveTail(false);
          return;
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split("\n\n");
          buffer = frames.pop() ?? "";

          for (const frame of frames) {
            for (const line of frame.split("\n")) {
              if (!line.startsWith("data:")) continue;
              const rawJson = line.slice(5).trim();
              if (!rawJson) continue;
              try {
                const parsed = JSON.parse(rawJson) as { line?: string };
                if (!parsed.line) continue;
                setRawLogs((current) => {
                  if (!initialized) {
                    initialized = true;
                    return parsed.line || "";
                  }
                  const combined = current ? `${current}\n${parsed.line}` : parsed.line || "";
                  const logLines = combined.split("\n");
                  return logLines.length > 1200 ? logLines.slice(-1200).join("\n") : combined;
                });
              } catch {
                // Ignore malformed SSE chunks.
              }
            }
          }
        }
      } catch {
        if (!controller.signal.aborted) {
          setLiveTail(false);
        }
      }
    };

    void consume();

    return () => {
      controller.abort();
    };
  }, [liveTail, exists, projectId]);

  const lines = useMemo(() => {
    const all = rawLogs.split(/\r?\n/).filter((l) => l.length > 0);
    const q = search.trim().toLowerCase();
    if (!q) return all;
    return all.filter((l) => l.toLowerCase().includes(q));
  }, [rawLogs, search]);

  useEffect(() => {
    if (!autoScroll) return;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines, autoScroll]);

  const downloadLogs = () => {
    const blob = new Blob([rawLogs], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `project-${projectId}-runtime.log`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="panel overflow-hidden">
      <div className="flex flex-wrap items-center gap-2.5 border-b border-line px-4 py-3">
        <div className="flex items-center gap-2">
          <Terminal className="h-4 w-4 text-dim" />
          <div>
            <h3 className="text-[12.5px] font-medium text-fg">Runtime Container Logs</h3>
            <p className="font-mono text-[10px] text-dim">
              {containerId ? `${containerId.slice(0, 12)} · ${containerState || "unknown"}` : "No container found"}
            </p>
          </div>
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <div className="relative w-48 sm:w-56">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-dim" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter container logs..."
              className="input-field h-7 pl-7 text-[11px]"
              aria-label="Filter runtime logs"
            />
          </div>

          <button
            type="button"
            onClick={() => setLiveTail((v) => !v)}
            disabled={!exists}
            aria-pressed={liveTail}
            className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-[11px] font-medium transition ${
              liveTail
                ? "border-accent/35 bg-accent/15 text-accent"
                : "border-line bg-raised text-muted hover:text-fg"
            } disabled:cursor-not-allowed disabled:opacity-50`}
          >
            <Radio className={`h-3 w-3 ${liveTail ? "animate-pulse" : ""}`} />
            {liveTail ? "Live Tail On" : "Live Tail"}
          </button>

          <button
            type="button"
            onClick={() => void fetchSnapshot()}
            disabled={loading}
            className="btn-secondary h-7 px-2.5 text-[11px]"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>

          <button
            type="button"
            onClick={downloadLogs}
            disabled={!rawLogs}
            className="btn-ghost h-7 px-2 text-[11px]"
          >
            <Download className="h-3 w-3" />
            Download
          </button>
        </div>
      </div>

      {error ? (
        <div className="border-b border-warn/20 bg-warn/[0.05] px-4 py-2 text-[11px] text-warn">
          {error}
        </div>
      ) : null}

      <div
        ref={scrollRef}
        className="h-[440px] overflow-y-auto bg-[#050507] p-3 font-mono text-[12.5px] leading-[1.6]"
      >
        {loading && lines.length === 0 ? (
          <div className="flex h-full items-center justify-center gap-2 text-dim">
            <Loader2 className="h-4 w-4 animate-spin text-fg" strokeWidth={1.75} />
            <span>Reading docker logs...</span>
          </div>
        ) : !exists ? (
          <div className="flex h-full items-center justify-center text-[12px] text-dim">
            Deploy this project first to stream live container runtime logs.
          </div>
        ) : lines.length === 0 ? (
          <div className="flex h-full items-center justify-center text-[12px] text-dim">
            {rawLogs ? "No runtime log lines match your filter." : "Container has not emitted any logs yet."}
          </div>
        ) : (
          lines.map((line, index) => (
            <div key={`${index}-${line.slice(0, 20)}`} className="flex gap-3 px-1 hover:bg-white/[0.025]">
              <span className="w-8 shrink-0 select-none text-right text-[11px] tabular-nums text-[#71717a]">
                {index + 1}
              </span>
              <span className={`min-w-0 flex-1 whitespace-pre-wrap break-words ${lineTone(line)}`}>
                {line}
              </span>
            </div>
          ))
        )}
      </div>

      <div className="flex items-center justify-between border-t border-line bg-panel px-4 py-2 text-[10.5px] text-dim">
        <span className="tabular-nums">{lines.length} lines</span>
        <label className="inline-flex cursor-pointer items-center gap-2 text-muted">
          <input
            type="checkbox"
            checked={autoScroll}
            onChange={(e) => setAutoScroll(e.target.checked)}
            className="accent-accent"
          />
          Auto-scroll
        </label>
      </div>
    </section>
  );
}

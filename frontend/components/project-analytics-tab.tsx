"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity, Check, Code2, Copy, Globe, Loader2, RefreshCw, Timer, Users, X } from "lucide-react";
import { analyticsScriptTag, api, projectProxyUrl } from "@/lib/api";
import type { Project, ProjectAnalyticsResponse } from "@/lib/types";
import { Modal } from "./modal";

function AnalyticsKpi({
  label,
  value,
  sub,
  icon: Icon,
  accent = false,
}: {
  label: string;
  value: string;
  sub: string;
  icon: typeof Activity;
  accent?: boolean;
}) {
  return (
    <div className="bg-panel px-4 py-3.5">
      <div className="flex items-center gap-1.5">
        <Icon className={`h-3.5 w-3.5 ${accent ? "text-accent" : "text-dim"}`} />
        <span className="text-[11px] text-muted">{label}</span>
      </div>
      <p className={`mt-2 font-mono text-[22px] font-medium leading-none tabular-nums ${accent ? "text-accent" : "text-fg"}`}>
        {value}
      </p>
      <p className="mt-1.5 text-[10px] text-dim">{sub}</p>
    </div>
  );
}

export default function ProjectAnalyticsTab({ project }: { project: Project }) {
  const [range, setRange] = useState<"24h" | "7d" | "30d">("24h");
  const [data, setData] = useState<ProjectAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [scriptModalOpen, setScriptModalOpen] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);
  const [copiedProxy, setCopiedProxy] = useState(false);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getProjectAnalytics(project.id, range);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load analytics.");
    } finally {
      setLoading(false);
    }
  }, [project.id, range]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const scriptSnippet = analyticsScriptTag(project.id);
  const proxyUrl = projectProxyUrl(project.imageBase);

  const copyText = async (text: string, which: "script" | "proxy") => {
    await navigator.clipboard.writeText(text).catch(() => undefined);
    if (which === "script") {
      setCopiedScript(true);
      window.setTimeout(() => setCopiedScript(false), 1_800);
    } else {
      setCopiedProxy(true);
      window.setTimeout(() => setCopiedProxy(false), 1_800);
    }
  };

  const maxRequests = Math.max(1, ...(data?.timeseries.map((b) => b.requests) ?? [1]));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Analytics range"
          className="inline-flex items-center gap-0.5 rounded-md border border-line bg-[#0a0b0d] p-0.5"
        >
          {(["24h", "7d", "30d"] as const).map((r) => (
            <button
              key={r}
              type="button"
              role="tab"
              aria-selected={range === r}
              onClick={() => setRange(r)}
              className={`h-7 rounded px-2.5 font-mono text-[11px] font-medium transition ${
                range === r ? "bg-raised text-fg" : "text-muted hover:text-fg"
              }`}
            >
              {r}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setScriptModalOpen(true)}
            className="btn-secondary h-7 px-3 text-[11px]"
          >
            <Code2 className="h-3.5 w-3.5" />
            Copy Analytics Script
          </button>
          <button
            type="button"
            onClick={() => void loadAnalytics()}
            disabled={loading}
            className="btn-secondary h-7 px-2.5 text-[11px]"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {error ? (
        <div className="rounded-lg border border-danger/20 bg-danger/[0.05] px-4 py-2.5 text-[11.5px] text-danger">
          {error}
        </div>
      ) : null}

      {loading && !data ? (
        <div className="flex h-48 items-center justify-center rounded-lg border border-line bg-panel">
          <Loader2 className="h-5 w-5 animate-spin text-accent" />
        </div>
      ) : data ? (
        <>
          <section className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line lg:grid-cols-4">
            <AnalyticsKpi
              icon={Activity}
              label="Total Requests"
              value={data.summary.totalRequests.toLocaleString()}
              sub={`in the last ${range}`}
              accent
            />
            <AnalyticsKpi
              icon={Users}
              label="Unique Visitors"
              value={data.summary.uniqueVisitors.toLocaleString()}
              sub="hashed daily IP"
            />
            <AnalyticsKpi
              icon={Globe}
              label="Error Rate"
              value={`${data.summary.errorRate}%`}
              sub="4xx + 5xx responses"
            />
            <AnalyticsKpi
              icon={Timer}
              label="Avg Response"
              value={`${data.summary.avgResponseTimeMs} ms`}
              sub="mean latency"
            />
          </section>

          <section className="panel overflow-hidden p-4">
            <div className="flex items-center justify-between gap-2 pb-3">
              <div>
                <h3 className="text-[12.5px] font-medium text-fg">Requests over time</h3>
                <p className="text-[10.5px] text-dim">
                  Traffic captured via proxy <code className="font-mono text-muted">/p/{project.imageBase}</code> or JS beacon
                </p>
              </div>
              <div className="flex items-center gap-3 text-[10px] text-dim">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-sm bg-accent/80" />
                  Requests
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-sm bg-danger/80" />
                  Errors
                </span>
              </div>
            </div>

            <div className="flex h-36 items-end gap-1 rounded-md border border-line bg-[#08090b] px-3 pb-2 pt-4">
              {data.timeseries.map((bucket) => {
                const pct = Math.max(2, Math.round((bucket.requests / maxRequests) * 100));
                const errPct =
                  bucket.requests > 0 ? Math.round((bucket.errors / bucket.requests) * 100) : 0;
                return (
                  <div
                    key={bucket.label}
                    className="group relative flex h-full flex-1 flex-col items-center justify-end"
                    title={`${bucket.label}: ${bucket.requests} requests (${bucket.errors} errors)`}
                  >
                    <div
                      className="w-full overflow-hidden rounded-t-sm bg-accent/70 transition-[height,background-color] duration-150 group-hover:bg-accent"
                      style={{ height: `${bucket.requests > 0 ? pct : 3}%`, opacity: bucket.requests > 0 ? 1 : 0.18 }}
                    >
                      {bucket.errors > 0 ? (
                        <div className="w-full bg-danger" style={{ height: `${errPct}%` }} />
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="mt-1.5 flex justify-between font-mono text-[9.5px] text-dim">
              <span>{data.timeseries[0]?.label || ""}</span>
              <span>{data.timeseries[Math.floor(data.timeseries.length / 2)]?.label || ""}</span>
              <span>{data.timeseries[data.timeseries.length - 1]?.label || ""}</span>
            </div>
          </section>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            <section className="panel overflow-hidden">
              <div className="panel-header">
                <h3 className="panel-title">Top Paths</h3>
              </div>
              <div className="divide-y divide-line/60 p-3 text-[11px]">
                {data.topPaths.length === 0 ? (
                  <p className="py-4 text-center text-dim">No requests recorded yet.</p>
                ) : (
                  data.topPaths.map((item) => (
                    <div key={item.path} className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                      <span className="truncate font-mono text-muted" title={item.path}>
                        {item.path}
                      </span>
                      <span className="shrink-0 font-mono text-fg tabular-nums">
                        {item.count} <span className="text-[10px] text-dim">({item.avgResponseTimeMs}ms)</span>
                      </span>
                    </div>
                  ))
                )}
              </div>
            </section>

            <section className="panel overflow-hidden">
              <div className="panel-header">
                <h3 className="panel-title">Top Referrers</h3>
              </div>
              <div className="divide-y divide-line/60 p-3 text-[11px]">
                {data.topReferrers.length === 0 ? (
                  <p className="py-4 text-center text-dim">No referrers recorded yet.</p>
                ) : (
                  data.topReferrers.map((item) => (
                    <div key={item.referrer} className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                      <span className="truncate text-muted">{item.referrer}</span>
                      <span className="shrink-0 font-mono text-fg tabular-nums">{item.count}</span>
                    </div>
                  ))
                )}
              </div>
            </section>

            <section className="panel overflow-hidden">
              <div className="panel-header">
                <h3 className="panel-title">Status Codes</h3>
              </div>
              <div className="grid grid-cols-2 gap-2 p-3">
                {[
                  { label: "2xx Success", count: data.statusBreakdown.s2xx, tone: "text-accent" },
                  { label: "3xx Redirect", count: data.statusBreakdown.s3xx, tone: "text-info" },
                  { label: "4xx Client Err", count: data.statusBreakdown.s4xx, tone: "text-warn" },
                  { label: "5xx Server Err", count: data.statusBreakdown.s5xx, tone: "text-danger" },
                ].map((bucket) => (
                  <div key={bucket.label} className="rounded-md border border-line bg-[#0a0b0d] p-2.5">
                    <p className="text-[10px] text-dim">{bucket.label}</p>
                    <p className={`mt-1 font-mono text-[16px] font-medium tabular-nums ${bucket.tone}`}>
                      {bucket.count.toLocaleString()}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </>
      ) : null}

      <Modal
        open={scriptModalOpen}
        onClose={() => setScriptModalOpen(false)}
        labelledBy="analytics-script-title"
        className="max-w-[560px] overflow-hidden rounded-xl border border-line bg-[#0c0d10] shadow-[0_30px_100px_rgba(0,0,0,0.7)]"
      >
        <div>
          <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
            <div>
              <h2 id="analytics-script-title" className="text-[14px] font-medium text-fg">
                Web Analytics Snippet
              </h2>
              <p className="mt-0.5 text-[11.5px] text-dim">
                Drop this one-line beacon into your app HTML or route traffic through the proxy URL.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setScriptModalOpen(false)}
              className="icon-btn h-7 w-7"
              aria-label="Close"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="space-y-4 p-5">
            <div>
              <p className="mb-1.5 text-[11px] font-medium text-muted">HTML Script Tag</p>
              <div className="flex items-center gap-2 rounded-md border border-line bg-[#07080a] p-2.5">
                <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-[11px] text-accent">
                  {scriptSnippet}
                </code>
                <button
                  type="button"
                  onClick={() => void copyText(scriptSnippet, "script")}
                  className="btn-secondary h-7 shrink-0 px-2.5 text-[10.5px]"
                >
                  {copiedScript ? <Check className="h-3.5 w-3.5 text-accent" strokeWidth={1.5} /> : <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />}
                  {copiedScript ? "Copied" : "Copy"}
                </button>
              </div>
            </div>

            <div>
              <p className="mb-1.5 text-[11px] font-medium text-muted">Tracked Reverse Proxy URL</p>
              <div className="flex items-center gap-2 rounded-md border border-line bg-[#07080a] p-2.5">
                <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted">
                  {proxyUrl}
                </code>
                <button
                  type="button"
                  onClick={() => void copyText(proxyUrl, "proxy")}
                  className="btn-secondary h-7 shrink-0 px-2.5 text-[10.5px]"
                >
                  {copiedProxy ? <Check className="h-3.5 w-3.5 text-accent" strokeWidth={1.5} /> : <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />}
                  {copiedProxy ? "Copied" : "Copy"}
                </button>
              </div>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}

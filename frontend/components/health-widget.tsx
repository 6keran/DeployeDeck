"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import {
  Activity,
  Clock3,
  Cpu,
  MemoryStick,
  Server,
  TriangleAlert,
} from "lucide-react";
import type { ServerStats } from "@/lib/types";
import { formatBytes, formatUptime } from "@/lib/format";

function usageTone(value: number | null): {
  text: string;
  bar: string;
  stroke: string;
} {
  if (value === null) {
    return { text: "text-zinc-500", bar: "bg-zinc-600", stroke: "#71717a" };
  }
  if (value >= 85) {
    return { text: "text-rose-300", bar: "bg-gradient-to-r from-rose-500 to-rose-300", stroke: "#fb7185" };
  }
  if (value >= 70) {
    return { text: "text-amber-300", bar: "bg-gradient-to-r from-amber-500 to-amber-300", stroke: "#fbbf24" };
  }
  return { text: "text-emerald-300", bar: "bg-gradient-to-r from-emerald-500 to-emerald-300", stroke: "#34d399" };
}

function Sparkline({ values, stroke }: { values: number[]; stroke: string }) {
  const width = 420;
  const height = 64;
  const safe = values.length > 1 ? values : [values[0] ?? 0, values[0] ?? 0];
  const stepX = width / Math.max(1, safe.length - 1);
  const points = safe.map((value, index) => {
    const x = index * stepX;
    const y = height - (Math.max(0, Math.min(100, value)) / 100) * (height - 6) - 3;
    return [x, y] as const;
  });
  const line = points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = `0,${height} ${line} ${width},${height}`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className="h-16 w-full overflow-visible"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="cpu-spark-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.22" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0.25, 0.5, 0.75].map((ratio) => (
        <line
          key={ratio}
          x1="0"
          x2={width}
          y1={height * ratio}
          y2={height * ratio}
          stroke="rgba(255,255,255,0.045)"
          strokeWidth="1"
        />
      ))}
      <polygon points={area} fill="url(#cpu-spark-fill)" />
      <motion.polyline
        points={line}
        fill="none"
        stroke={stroke}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.8 }}
      />
    </svg>
  );
}

function MetricTile({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Server;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-zinc-600">
        <Icon className="h-3 w-3" />
        <span className="text-[9px] font-semibold uppercase tracking-[0.14em]">{label}</span>
      </div>
      <p className="mt-1 truncate font-mono text-[11px] text-zinc-300" title={value}>
        {value}
      </p>
    </div>
  );
}

export default function HealthWidget({ stats }: { stats: ServerStats | null }) {
  const [cpuHistory, setCpuHistory] = useState<number[]>([]);
  const [ramHistory, setRamHistory] = useState<number[]>([]);

  useEffect(() => {
    if (!stats) return;
    setCpuHistory((current) => [...current.slice(-23), stats.cpuUsage]);
    setRamHistory((current) => [...current.slice(-23), stats.memoryUsage]);
  }, [stats?.serverTime]); // eslint-disable-line react-hooks/exhaustive-deps

  const cpuTone = usageTone(stats?.cpuUsage ?? null);
  const ramTone = usageTone(stats?.memoryUsage ?? null);
  const dockerReady = stats?.docker.available ?? false;

  return (
    <motion.section
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, delay: 0.12 }}
      className="surface-elevated h-full overflow-hidden"
    >
      <div className="panel-heading">
        <div>
          <p className="muted-label">Live server health</p>
          <h2 className="mt-1 text-sm font-semibold text-zinc-100">EC2 runtime telemetry</h2>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/20 bg-emerald-500/[0.07] px-2.5 py-1 text-[9px] font-semibold uppercase tracking-[0.14em] text-emerald-300">
          <span className="relative flex h-1.5 w-1.5">
            {stats ? (
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
            ) : null}
            <span className="relative h-1.5 w-1.5 rounded-full bg-emerald-400" />
          </span>
          Live
        </span>
      </div>

      <div className="space-y-4 p-5">
        <div className="grid gap-3 sm:grid-cols-[1.2fr_0.8fr]">
          <div className="rounded-xl border border-white/[0.07] bg-black/20 p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5">
                  <Cpu className="h-3.5 w-3.5 text-emerald-400/80" />
                  <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
                    CPU load
                  </p>
                </div>
                {stats ? (
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className={`text-3xl font-semibold tabular-nums tracking-tight ${cpuTone.text}`}>
                      {stats.cpuUsage.toFixed(1)}
                      <span className="ml-0.5 text-base font-normal text-zinc-600">%</span>
                    </span>
                    <span className="text-[10px] text-zinc-600">{stats.cpuCount} vCPU</span>
                  </div>
                ) : (
                  <div className="skeleton mt-2 h-8 w-28" />
                )}
              </div>
              <div className="flex flex-col items-end gap-1.5">
                <span className="rounded-md border border-white/[0.07] bg-white/[0.03] px-2 py-1 font-mono text-[9px] text-zinc-500">
                  1m {stats ? stats.loadAvg[0]?.toFixed(2) : "—"}
                </span>
                <span className="rounded-md border border-white/[0.07] bg-white/[0.03] px-2 py-1 font-mono text-[9px] text-zinc-500">
                  5m {stats ? stats.loadAvg[1]?.toFixed(2) : "—"}
                </span>
              </div>
            </div>

            <div className="mt-3 h-16">
              {stats ? (
                <Sparkline values={cpuHistory} stroke={cpuTone.stroke} />
              ) : (
                <div className="skeleton h-full w-full" />
              )}
            </div>
            <div className="mt-1 flex items-center justify-between text-[9px] font-mono text-zinc-600">
              <span>past {Math.max(cpuHistory.length - 1, 0) * 4}s</span>
              <span>load avg {stats ? stats.loadAvg.map((value) => value.toFixed(2)).join(" · ") : "—"}</span>
            </div>
          </div>

          <div className="rounded-xl border border-white/[0.07] bg-black/20 p-4">
            <div className="flex items-center gap-1.5">
              <MemoryStick className="h-3.5 w-3.5 text-sky-400/80" />
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
                RAM usage
              </p>
            </div>
            {stats ? (
              <>
                <div className="mt-2 flex items-baseline gap-1.5">
                  <span className={`text-3xl font-semibold tabular-nums tracking-tight ${ramTone.text}`}>
                    {stats.memoryUsage.toFixed(1)}
                    <span className="ml-0.5 text-base font-normal text-zinc-600">%</span>
                  </span>
                </div>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                  <motion.div
                    className={`h-full rounded-full ${ramTone.bar}`}
                    initial={{ width: "0%" }}
                    animate={{ width: `${Math.min(100, stats.memoryUsage)}%` }}
                    transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
                  />
                </div>
                <div className="mt-2.5 flex items-center justify-between font-mono text-[10px] text-zinc-500">
                  <span>{formatBytes(stats.memoryUsed)}</span>
                  <span className="text-zinc-700">/</span>
                  <span>{formatBytes(stats.memoryTotal)}</span>
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-white/[0.05] pt-2.5 text-[10px]">
                  <span className="text-zinc-600">Sparkline</span>
                  <div className="flex h-4 items-end gap-0.5">
                    {ramHistory.slice(-12).map((value, index) => (
                      <span
                        key={`${index}-${value}`}
                        className="w-1 rounded-sm bg-sky-400/50"
                        style={{ height: `${Math.max(15, Math.min(100, value))}%` }}
                      />
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <div className="mt-3 space-y-3">
                <div className="skeleton h-8 w-24" />
                <div className="skeleton h-1.5 w-full" />
                <div className="skeleton h-2.5 w-28" />
              </div>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <MetricTile
            icon={Clock3}
            label="Uptime"
            value={stats ? formatUptime(stats.uptime) : "—"}
          />
          <MetricTile
            icon={Activity}
            label="Process"
            value={stats ? formatUptime(stats.processUptime) : "—"}
          />
          <MetricTile
            icon={Server}
            label="Host"
            value={stats?.hostname || "—"}
          />
          <MetricTile
            icon={Cpu}
            label="Platform"
            value={stats ? `${stats.platform} ${stats.arch}` : "—"}
          />
        </div>

        <div
          className={`flex items-start gap-2 rounded-lg border px-3 py-2.5 ${
            dockerReady
              ? "border-emerald-500/15 bg-emerald-500/[0.04]"
              : "border-amber-500/20 bg-amber-500/[0.05]"
          }`}
        >
          {dockerReady ? (
            <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
          ) : (
            <TriangleAlert className="mt-0.5 h-3 w-3 shrink-0 text-amber-400" />
          )}
          <div className="min-w-0 flex-1">
            <p
              className={`text-[11px] font-medium ${
                dockerReady ? "text-emerald-300/90" : "text-amber-300"
              }`}
            >
              {dockerReady
                ? `Docker engine connected${stats?.docker.version ? ` · v${stats.docker.version}` : ""}`
                : "Docker engine unavailable"}
            </p>
            <p className="mt-0.5 truncate font-mono text-[9px] text-zinc-600" title={stats?.docker.error || stats?.docker.socket}>
              {dockerReady
                ? stats?.docker.socket || "/var/run/docker.sock"
                : stats?.docker.error || "Waiting for server telemetry…"}
            </p>
          </div>
        </div>
      </div>
    </motion.section>
  );
}

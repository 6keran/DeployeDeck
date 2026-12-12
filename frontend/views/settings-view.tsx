"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Check,
  CheckCircle2,
  Clock3,
  Copy,
  Cpu,
  Database,
  Globe,
  HardDrive,
  KeyRound,
  Loader2,
  MemoryStick,
  RefreshCw,
  Server,
  ShieldCheck,
  Terminal,
  Trash2,
  TriangleAlert,
  Webhook,
} from "lucide-react";
import { api, getApiBase, getSocketUrl } from "@/lib/api";
import { formatBytes, formatUptime } from "@/lib/format";
import type { SettingsResponse } from "@/lib/types";
import { useToast } from "@/components/toast-provider";

function CopyField({
  label,
  value,
  mono = true,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const area = document.createElement("textarea");
      area.value = value;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      document.body.removeChild(area);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1_600);
  };

  return (
    <div>
      <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-600">
        {label}
      </p>
      <div className="flex items-center gap-2 rounded-lg border border-white/[0.07] bg-black/25 px-3 py-2">
        <code
          className={`min-w-0 flex-1 truncate text-[11px] text-zinc-300 ${mono ? "font-mono" : ""}`}
          title={value}
        >
          {value}
        </code>
        <button
          type="button"
          onClick={copy}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-zinc-500 transition hover:bg-white/5 hover:text-zinc-200"
          aria-label={`Copy ${label}`}
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
        </button>
      </div>
    </div>
  );
}

function StatusRow({
  label,
  detail,
  configured,
  icon: Icon,
}: {
  label: string;
  detail: string;
  configured: boolean;
  icon: typeof ShieldCheck;
}) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-white/[0.05] py-2.5 last:border-b-0 last:pb-0 first:pt-0">
      <div className="flex items-start gap-2">
        <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-600" />
        <div>
          <p className="text-[11px] font-medium text-zinc-300">{label}</p>
          <p className="mt-0.5 text-[10px] leading-4 text-zinc-600">{detail}</p>
        </div>
      </div>
      <span
        className={`mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[8px] font-semibold uppercase tracking-[0.1em] ${
          configured
            ? "border-emerald-500/20 bg-emerald-500/[0.07] text-emerald-400"
            : "border-amber-500/20 bg-amber-500/[0.07] text-amber-400"
        }`}
      >
        <span className={`h-1 w-1 rounded-full ${configured ? "bg-emerald-400" : "bg-amber-400"}`} />
        {configured ? "ready" : "optional"}
      </span>
    </div>
  );
}

function RuntimeStat({
  label,
  value,
  icon: Icon,
}: {
  label: string;
  value: string;
  icon: typeof Cpu;
}) {
  return (
    <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-zinc-600">
        <Icon className="h-3 w-3" />
        <span className="text-[9px] font-semibold uppercase tracking-[0.14em]">{label}</span>
      </div>
      <p className="mt-1 truncate font-mono text-[10px] text-zinc-300" title={value}>
        {value}
      </p>
    </div>
  );
}

export default function SettingsView() {
  const { pushToast } = useToast();
  const [settings, setSettings] = useState<SettingsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadSettings = useCallback(async (showSpinner = false) => {
    if (showSpinner) setRefreshing(true);
    try {
      const response = await api.getSettings();
      if (!mountedRef.current) return;
      setSettings(response);
      setError(null);
    } catch (loadError) {
      if (!mountedRef.current) return;
      setError(loadError instanceof Error ? loadError.message : "Could not load server settings.");
    } finally {
      if (mountedRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const apiBase = getApiBase();
  const socketUrl = getSocketUrl();
  const webhookUrl = `${apiBase}/api/webhooks/github`;

  const clearNotifications = async () => {
    setClearing(true);
    try {
      await api.clearNotifications();
      if (!mountedRef.current) return;
      pushToast({
        type: "success",
        title: "Notification history cleared",
        message: "All stored deployment notifications were removed.",
      });
      setConfirmClear(false);
    } catch (clearError) {
      if (!mountedRef.current) return;
      pushToast({
        type: "error",
        title: "Could not clear notifications",
        message: clearError instanceof Error ? clearError.message : "Unexpected error.",
      });
    } finally {
      if (mountedRef.current) setClearing(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <p className="muted-label">Control plane configuration</p>
            <span className="rounded-full border border-white/10 bg-white/[0.03] px-1.5 py-0.5 font-mono text-[9px] text-zinc-500">
              read only
            </span>
          </div>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-zinc-500">
            Runtime values come from environment variables on the EC2 host. Update{" "}
            <code className="text-zinc-400">backend/.env</code> and restart the backend to change
            them.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadSettings(true)}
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
                onClick={() => void loadSettings(true)}
                className="text-[10px] font-semibold uppercase tracking-wide text-rose-300 hover:text-rose-200"
              >
                Retry
              </button>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {loading ? (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
          <div className="space-y-5 xl:col-span-2">
            {[0, 1].map((card) => (
              <div key={card} className="rounded-2xl border border-white/10 bg-zinc-900/30 p-5">
                <div className="skeleton h-3 w-36" />
                <div className="mt-4 space-y-3">
                  <div className="skeleton h-10 w-full" />
                  <div className="skeleton h-10 w-full" />
                  <div className="skeleton h-10 w-full" />
                </div>
              </div>
            ))}
          </div>
          <div className="rounded-2xl border border-white/10 bg-zinc-900/30 p-5">
            <div className="skeleton h-3 w-32" />
            <div className="mt-4 space-y-4">
              {[0, 1, 2, 3].map((row) => (
                <div key={row} className="skeleton h-8 w-full" />
              ))}
            </div>
          </div>
        </div>
      ) : settings ? (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
          <div className="space-y-5 xl:col-span-2">
            <motion.section
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              className="surface-elevated overflow-hidden"
            >
              <div className="panel-heading">
                <div>
                  <p className="muted-label">Network</p>
                  <h2 className="mt-1 text-sm font-semibold text-zinc-100">Connection endpoints</h2>
                </div>
                <Globe className="h-4 w-4 text-zinc-600" />
              </div>
              <div className="space-y-4 p-5">
                <CopyField label="Backend API" value={apiBase} />
                <CopyField label="Socket.IO endpoint" value={socketUrl} />
                <CopyField label="GitHub webhook payload URL" value={webhookUrl} />
                <p className="text-[10px] leading-5 text-zinc-600">
                  The frontend resolves the backend from <code className="text-zinc-500">window.location.hostname</code>.
                  Set <code className="text-zinc-500">NEXT_PUBLIC_API_URL</code> before building to
                  override it behind a reverse proxy.
                </p>
              </div>
            </motion.section>

            <motion.section
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.05 }}
              className="surface-elevated overflow-hidden"
            >
              <div className="panel-heading">
                <div>
                  <p className="muted-label">Automation</p>
                  <h2 className="mt-1 text-sm font-semibold text-zinc-100">GitHub push webhook</h2>
                </div>
                <Webhook className="h-4 w-4 text-zinc-600" />
              </div>
              <div className="space-y-4 p-5">
                <ol className="space-y-3">
                  {[
                    "Open the GitHub repository → Settings → Webhooks → Add webhook.",
                    `Set the Payload URL to ${webhookUrl}.`,
                    "Choose Content type: application/json and select the push event.",
                    "If GITHUB_WEBHOOK_SECRET is configured, paste the same secret in GitHub.",
                    "Deployments trigger automatically when the tracked branch receives a push.",
                  ].map((step, index) => (
                    <li key={step} className="flex gap-3">
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-white/10 bg-white/[0.03] font-mono text-[9px] text-zinc-500">
                        {index + 1}
                      </span>
                      <p className="text-[11px] leading-5 text-zinc-500">{step}</p>
                    </li>
                  ))}
                </ol>
                <div className="rounded-lg border border-white/[0.07] bg-black/30 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-zinc-600">
                      backend/.env
                    </p>
                    <span className="font-mono text-[9px] text-zinc-700">optional</span>
                  </div>
                  <pre className="mt-2 overflow-x-auto font-mono text-[10px] leading-5 text-zinc-400">
{`GITHUB_TOKEN=ghp_xxxxxxxxxxxxxxxxx
GITHUB_WEBHOOK_SECRET=change-me
PORT_RANGE_START=8001
PORT_RANGE_END=8010`}
                  </pre>
                </div>
              </div>
            </motion.section>

            <motion.section
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 }}
              className="surface-elevated overflow-hidden"
            >
              <div className="panel-heading">
                <div>
                  <p className="muted-label">Persistence</p>
                  <h2 className="mt-1 text-sm font-semibold text-zinc-100">Storage locations</h2>
                </div>
                <Database className="h-4 w-4 text-zinc-600" />
              </div>
              <div className="grid gap-3 p-5 sm:grid-cols-2">
                <CopyField label="SQLite database" value={settings.config.databasePath} />
                <CopyField label="Build logs" value={settings.config.logsDir} />
                <CopyField label="Clone workspaces" value={settings.config.workspacesDir} />
                <CopyField label="Data root" value={settings.config.dataDir} />
              </div>
            </motion.section>
          </div>

          <div className="space-y-5">
            <motion.section
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              className="surface-elevated overflow-hidden"
            >
              <div className="panel-heading">
                <div>
                  <p className="muted-label">Integrations</p>
                  <h2 className="mt-1 text-sm font-semibold text-zinc-100">Service status</h2>
                </div>
                <ShieldCheck className="h-4 w-4 text-zinc-600" />
              </div>
              <div className="p-5">
                <StatusRow
                  label="Docker engine"
                  detail={
                    settings.docker.available
                      ? `Connected${settings.docker.version ? ` · v${settings.docker.version}` : ""}`
                      : settings.docker.error || "Daemon unreachable"
                  }
                  configured={settings.docker.available}
                  icon={Server}
                />
                <StatusRow
                  label="GitHub API token"
                  detail={
                    settings.config.githubTokenConfigured
                      ? "Authenticated rate limit active"
                      : "Public API · 60 requests/hour"
                  }
                  configured={settings.config.githubTokenConfigured}
                  icon={KeyRound}
                />
                <StatusRow
                  label="Webhook signature"
                  detail={
                    settings.config.webhookSecretConfigured
                      ? "HMAC SHA-256 verification enabled"
                      : "Verification disabled · secret is optional"
                  }
                  configured={settings.config.webhookSecretConfigured}
                  icon={Webhook}
                />
                <StatusRow
                  label="Docker socket"
                  detail={settings.docker.socket}
                  configured={settings.docker.available}
                  icon={Terminal}
                />
              </div>
            </motion.section>

            <motion.section
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.05 }}
              className="surface-elevated overflow-hidden"
            >
              <div className="panel-heading">
                <div>
                  <p className="muted-label">Host</p>
                  <h2 className="mt-1 text-sm font-semibold text-zinc-100">Runtime</h2>
                </div>
                <Server className="h-4 w-4 text-zinc-600" />
              </div>
              <div className="grid grid-cols-2 gap-2 p-5">
                <RuntimeStat icon={Server} label="Hostname" value={settings.server.hostname} />
                <RuntimeStat
                  icon={Globe}
                  label="Platform"
                  value={`${settings.server.platform} ${settings.server.arch}`}
                />
                <RuntimeStat icon={Terminal} label="Node" value={settings.server.nodeVersion} />
                <RuntimeStat icon={Cpu} label="vCPU" value={String(settings.server.cpuCount)} />
                <RuntimeStat
                  icon={MemoryStick}
                  label="Memory"
                  value={formatBytes(settings.server.memoryTotal)}
                />
                <RuntimeStat
                  icon={Clock3}
                  label="Uptime"
                  value={formatUptime(settings.server.uptime)}
                />
                <RuntimeStat
                  icon={HardDrive}
                  label="Port range"
                  value={`${settings.config.portRange[0]}–${settings.config.portRange[1]}`}
                />
                <RuntimeStat
                  icon={Database}
                  label="Bind address"
                  value={`${settings.config.bindHost}:${settings.config.apiPort}`}
                />
              </div>
            </motion.section>

            <motion.section
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 }}
              className="rounded-2xl border border-rose-500/15 bg-rose-500/[0.025] p-5"
            >
              <div className="flex items-center gap-2">
                <Trash2 className="h-4 w-4 text-rose-400/80" />
                <h2 className="text-sm font-semibold text-zinc-100">Notification history</h2>
              </div>
              <p className="mt-1.5 text-[11px] leading-5 text-zinc-500">
                Remove all stored deployment notifications. This does not affect projects,
                deployments or log files.
              </p>
              <div className="mt-3">
                {confirmClear ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void clearNotifications()}
                      disabled={clearing}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-[11px] font-semibold text-rose-300 transition hover:bg-rose-500/15 disabled:opacity-50"
                    >
                      {clearing ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
                      Yes, clear all
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className="btn-secondary h-8 px-3 text-[11px]"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-[11px] font-medium text-zinc-400 transition hover:border-rose-500/20 hover:text-rose-300"
                  >
                    <Trash2 className="h-3 w-3" />
                    Clear notifications
                  </button>
                )}
              </div>
            </motion.section>

            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/15 bg-emerald-500/[0.035] px-4 py-3">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400/80" />
              <p className="text-[10px] leading-4 text-zinc-500">
                DeployDeck v1.0 · Node agent, SQLite, Docker socket and Socket.io are configured.
              </p>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

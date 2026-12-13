"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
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
import PageHeader from "@/components/page-header";
import NotificationWebhooksPanel from "@/components/notification-webhooks-panel";
import { useToast } from "@/components/toast-provider";

function CopyField({ label, value }: { label: string; value: string }) {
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
      <p className="mb-1.5 text-[11px] font-medium text-muted">{label}</p>
      <div className="flex h-9 items-center gap-2 rounded-md border border-line bg-[#0a0b0d] pl-3 pr-1 transition focus-within:border-accent/40">
        <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted" title={value}>
          {value}
        </code>
        <button
          type="button"
          onClick={() => void copy()}
          className="grid h-7 w-7 shrink-0 place-items-center rounded text-dim transition hover:bg-white/[0.05] hover:text-fg"
          aria-label={`Copy ${label}`}
        >
          {copied ? <Check className="h-3.5 w-3.5 text-accent" /> : <Copy className="h-3.5 w-3.5" />}
        </button>
      </div>
    </div>
  );
}

function StatusRow({
  label,
  detail,
  ok,
  optional = false,
  mono = false,
  icon: Icon,
}: {
  label: string;
  detail: string;
  ok: boolean;
  optional?: boolean;
  mono?: boolean;
  icon: typeof ShieldCheck;
}) {
  const statusLabel = ok ? "Connected" : optional ? "Not set" : "Unavailable";
  const pillTone = ok
    ? "border-accent/20 bg-accent/[0.06] text-accent"
    : optional
      ? "border-line bg-white/[0.025] text-muted"
      : "border-warn/25 bg-warn/[0.07] text-warn";
  const dot = ok ? "bg-accent" : optional ? "bg-dim" : "bg-warn";

  return (
    <div className="flex items-start justify-between gap-3 border-b border-line/60 py-2.5 first:pt-0 last:border-b-0 last:pb-0">
      <div className="flex min-w-0 items-start gap-2.5">
        <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-dim" />
        <div className="min-w-0">
          <p className="text-[11.5px] font-medium text-fg">{label}</p>
          <p
            className={`mt-0.5 break-words leading-4 text-dim ${
              mono ? "font-mono text-[10px]" : "text-[10.5px]"
            }`}
          >
            {detail}
          </p>
        </div>
      </div>
      <span
        className={`mt-0.5 inline-flex shrink-0 items-center gap-1.5 rounded border px-1.5 py-0.5 text-[9.5px] font-medium leading-none ${pillTone}`}
      >
        <span className={`h-1 w-1 rounded-full ${dot}`} />
        {statusLabel}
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
    <div className="min-w-0 rounded-md border border-line bg-[#0a0b0d] px-3 py-2">
      <div className="flex items-center gap-1.5 text-dim">
        <Icon className="h-3 w-3" />
        <span className="text-[9.5px] font-medium uppercase tracking-[0.1em]">{label}</span>
      </div>
      <p className="mt-1 truncate font-mono text-[11px] text-muted" title={value}>
        {value}
      </p>
    </div>
  );
}

const WEBHOOK_STEPS = [
  "Open the repository on GitHub and go to Settings → Webhooks → Add webhook.",
  "Paste the payload URL above and set the content type to application/json.",
  "Select the push event. Pushes to a tracked branch trigger a deployment.",
  "If GITHUB_WEBHOOK_SECRET is set on the backend, use the same secret on GitHub.",
];

export default function SettingsView() {
  const { pushToast } = useToast();
  const [tab, setTab] = useState<"general" | "notifications">("general");
  const [settings, setSettings] = useState<SettingsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [pruning, setPruning] = useState(false);
  const [lastPruneMessage, setLastPruneMessage] = useState<string | null>(null);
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

  const pruneImages = async () => {
    setPruning(true);
    try {
      const result = await api.pruneDockerImages();
      if (!mountedRef.current) return;
      setLastPruneMessage(result.message);
      pushToast({
        type: "success",
        title: "Docker images pruned",
        message: `Reclaimed ${result.reclaimedSpace}.`,
      });
    } catch (pruneError) {
      if (!mountedRef.current) return;
      pushToast({
        type: "error",
        title: "Docker prune failed",
        message: pruneError instanceof Error ? pruneError.message : "Could not prune unused images.",
      });
    } finally {
      if (mountedRef.current) setPruning(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Runtime configuration, integration endpoints and storage paths for this host."
        actions={
          <button
            type="button"
            onClick={() => void loadSettings(true)}
            disabled={refreshing}
            className="btn-secondary"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </button>
        }
      />

      <div
        role="tablist"
        aria-label="Portal settings sections"
        className="inline-flex items-center gap-0.5 rounded-md border border-line bg-[#0a0b0d] p-0.5"
      >
        {(
          [
            { id: "general", label: "General & Runtime" },
            { id: "notifications", label: "Notifications" },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
            className={`h-7 rounded px-3 text-[11.5px] font-medium transition ${
              tab === item.id ? "bg-raised text-fg" : "text-muted hover:text-fg"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "notifications" ? (
        <NotificationWebhooksPanel
          projectId={null}
          title="Global Notification Webhooks"
          description="Receive alerts across all projects in Discord, Slack, or any HTTP webhook endpoint."
        />
      ) : (
        <>
          <div className="flex items-start gap-2.5 rounded-lg border border-line bg-white/[0.015] px-4 py-3">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-dim" />
            <p className="text-[11.5px] leading-5 text-muted">
              Values come from host environment variables. Edit{" "}
              <code className="font-mono text-[11px] text-fg">backend/.env</code> and restart the
              backend to apply changes.
            </p>
          </div>

      {error ? (
        <div className="flex items-center gap-2 rounded-lg border border-danger/20 bg-danger/[0.05] px-4 py-2.5">
          <TriangleAlert className="h-3.5 w-3.5 shrink-0 text-danger" />
          <p className="min-w-0 flex-1 text-[11.5px] text-danger/90">{error}</p>
          <button
            type="button"
            onClick={() => void loadSettings(true)}
            className="shrink-0 text-[10.5px] font-medium text-danger hover:text-[#fca5a5]"
          >
            Retry
          </button>
        </div>
      ) : null}

      {loading ? (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.65fr)_minmax(310px,0.8fr)]">
          <div className="space-y-5">
            {[0, 1, 2].map((card) => (
              <div key={card} className="panel p-4">
                <div className="skeleton h-3 w-36" />
                <div className="mt-4 space-y-3">
                  <div className="skeleton h-9 w-full" />
                  <div className="skeleton h-9 w-full" />
                  <div className="skeleton h-9 w-full" />
                </div>
              </div>
            ))}
          </div>
          <div className="space-y-5">
            {[0, 1].map((card) => (
              <div key={card} className="panel p-4">
                <div className="skeleton h-3 w-32" />
                <div className="mt-4 space-y-4">
                  {[0, 1, 2, 3].map((row) => (
                    <div key={row} className="skeleton h-8 w-full" />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : settings ? (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.65fr)_minmax(310px,0.8fr)]">
          <div className="space-y-5">
            <section className="panel overflow-hidden">
              <div className="panel-header">
                <div>
                  <h2 className="panel-title">Endpoints</h2>
                  <p className="panel-caption mt-0.5">Addresses used by the portal and integrations</p>
                </div>
                <Globe className="h-4 w-4 text-dim" strokeWidth={1.8} />
              </div>
              <div className="space-y-3.5 p-4">
                <CopyField label="Backend API" value={apiBase} />
                <CopyField label="Socket.IO endpoint" value={socketUrl} />
                <CopyField label="GitHub webhook URL" value={webhookUrl} />
                <p className="text-[10.5px] leading-5 text-dim">
                  Resolved at runtime from{" "}
                  <code className="font-mono text-muted">window.location.hostname</code> unless{" "}
                  <code className="font-mono text-muted">NEXT_PUBLIC_API_URL</code> is set at build
                  time.
                </p>
              </div>
            </section>

            <section className="panel overflow-hidden">
              <div className="panel-header">
                <div>
                  <h2 className="panel-title">GitHub webhook</h2>
                  <p className="panel-caption mt-0.5">Trigger deployments on push</p>
                </div>
                <Webhook className="h-4 w-4 text-dim" strokeWidth={1.8} />
              </div>
              <div className="p-4">
                <ol className="space-y-3">
                  {WEBHOOK_STEPS.map((step, index) => (
                    <li key={step} className="flex gap-3">
                      <span className="mt-px grid h-5 w-5 shrink-0 place-items-center rounded border border-line bg-white/[0.025] font-mono text-[10px] text-muted">
                        {index + 1}
                      </span>
                      <p className="text-[11.5px] leading-5 text-muted">{step}</p>
                    </li>
                  ))}
                </ol>
              </div>
            </section>

            <section className="panel overflow-hidden">
              <div className="panel-header">
                <div>
                  <h2 className="panel-title">Storage</h2>
                  <p className="panel-caption mt-0.5">Files written by the backend</p>
                </div>
                <Database className="h-4 w-4 text-dim" strokeWidth={1.8} />
              </div>
              <div className="grid gap-3.5 p-4 sm:grid-cols-2">
                <CopyField label="SQLite database" value={settings.config.databasePath} />
                <CopyField label="Build logs" value={settings.config.logsDir} />
                <CopyField label="Clone workspaces" value={settings.config.workspacesDir} />
                <CopyField label="Data root" value={settings.config.dataDir} />
              </div>
            </section>
          </div>

          <div className="space-y-5">
            <section className="panel overflow-hidden">
              <div className="panel-header">
                <h2 className="panel-title">Services</h2>
                <ShieldCheck className="h-4 w-4 text-dim" strokeWidth={1.8} />
              </div>
              <div className="p-4">
                <StatusRow
                  label="Docker Engine"
                  detail={
                    settings.docker.available
                      ? `Connected${settings.docker.version ? ` · v${settings.docker.version}` : ""}`
                      : settings.docker.error || "Daemon unreachable"
                  }
                  ok={settings.docker.available}
                  icon={Server}
                />
                <StatusRow
                  label="GitHub API token"
                  detail={
                    settings.config.githubTokenConfigured
                      ? "Authenticated rate limit active"
                      : "Public API · 60 requests per hour"
                  }
                  ok={settings.config.githubTokenConfigured}
                  optional
                  icon={KeyRound}
                />
                <StatusRow
                  label="Webhook signature"
                  detail={
                    settings.config.webhookSecretConfigured
                      ? "HMAC SHA-256 verification enabled"
                      : "Verification disabled · secret is optional"
                  }
                  ok={settings.config.webhookSecretConfigured}
                  optional
                  icon={Webhook}
                />
                <StatusRow
                  label="Docker socket"
                  detail={settings.docker.socket}
                  ok={settings.docker.available}
                  mono
                  icon={Terminal}
                />
              </div>
            </section>

            <section className="panel overflow-hidden">
              <div className="panel-header">
                <h2 className="panel-title">Host runtime</h2>
                <Server className="h-4 w-4 text-dim" strokeWidth={1.8} />
              </div>
              <div className="grid grid-cols-2 gap-2 p-3">
                <RuntimeStat icon={Server} label="Hostname" value={settings.server.hostname} />
                <RuntimeStat
                  icon={Globe}
                  label="Platform"
                  value={`${settings.server.platform}/${settings.server.arch}`}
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
                  label="Bind"
                  value={`${settings.config.bindHost}:${settings.config.apiPort}`}
                />
              </div>
            </section>

            <section className="panel overflow-hidden">
              <div className="panel-header">
                <div>
                  <h2 className="panel-title">Docker maintenance</h2>
                  <p className="panel-caption mt-0.5">Free disk space from dangling or unused images</p>
                </div>
                <HardDrive className="h-4 w-4 text-dim" strokeWidth={1.8} />
              </div>
              <div className="space-y-3 p-4">
                <p className="text-[11px] leading-5 text-muted">
                  Runs <code className="font-mono text-fg">docker image prune -f</code> to reclaim disk
                  space on this server without stopping running containers.
                </p>
                {lastPruneMessage ? (
                  <p className="rounded border border-accent/20 bg-accent/[0.06] px-2.5 py-1.5 font-mono text-[10.5px] text-accent">
                    {lastPruneMessage}
                  </p>
                ) : null}
                <button
                  type="button"
                  onClick={() => void pruneImages()}
                  disabled={pruning}
                  className="btn-secondary h-7 px-3 text-[11px]"
                >
                  {pruning ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Trash2 className="h-3 w-3" />
                  )}
                  {pruning ? "Pruning…" : "Prune Unused Docker Images"}
                </button>
              </div>
            </section>

            <section className="overflow-hidden rounded-lg border border-danger/20 bg-danger/[0.025]">
              <div className="border-b border-danger/15 px-4 py-2.5">
                <div className="flex items-center gap-2">
                  <Trash2 className="h-3.5 w-3.5 text-danger" />
                  <h2 className="text-[12.5px] font-medium text-fg">Notification history</h2>
                </div>
              </div>
              <div className="p-4">
                <p className="text-[11px] leading-5 text-muted">
                  Remove all stored deployment notifications. Projects, deployments and log files
                  are not affected.
                </p>
                <div className="mt-3">
                  {confirmClear ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void clearNotifications()}
                        disabled={clearing}
                        className="btn-danger h-7 px-2.5 text-[11px]"
                      >
                        {clearing ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Trash2 className="h-3 w-3" />
                        )}
                        {clearing ? "Clearing…" : "Confirm clear"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClear(false)}
                        className="btn-secondary h-7 px-2.5 text-[11px]"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClear(true)}
                      className="inline-flex h-7 items-center gap-1.5 rounded-md border border-line bg-raised px-2.5 text-[11px] font-medium text-muted transition hover:border-danger/30 hover:text-danger"
                    >
                      <Trash2 className="h-3 w-3" />
                      Clear notifications
                    </button>
                  )}
                </div>
              </div>
            </section>
          </div>
        </div>
      ) : null}
        </>
      )}
    </div>
  );
}

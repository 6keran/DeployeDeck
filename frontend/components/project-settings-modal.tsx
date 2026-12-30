"use client";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Check,
  Copy,
  Eye,
  EyeOff,
  Github,
  Globe,
  HardDrive,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  Webhook,
  X,
} from "lucide-react";
import { api, getApiBase } from "@/lib/api";
import type { Project, VolumeMount } from "@/lib/types";
import EnvVarsEditor, {
  type EnvVarDraft,
  toEnvVarDrafts,
  toEnvVarPayloads,
  validateEnvVarDrafts,
} from "./env-vars-editor";
import { SlideOverDrawer } from "./slide-over-drawer";
import { useToast } from "./toast-provider";

type SettingsModalTab = "domain" | "env" | "volumes" | "webhooks" | "danger";

export default function ProjectSettingsModal({
  project,
  onClose,
  onUpdated,
  onDeleted,
  onOpenFullDetails,
}: {
  project: Project | null;
  onClose: () => void;
  onUpdated: (project: Project) => void;
  onDeleted: (projectId: number) => void;
  onOpenFullDetails?: (project: Project) => void;
}) {
  const { pushToast } = useToast();
  const [tab, setTab] = useState<SettingsModalTab>("domain");

  // Domain state
  const [customDomain, setCustomDomain] = useState("");
  const [savingDomain, setSavingDomain] = useState(false);
  const [domainError, setDomainError] = useState<string | null>(null);
  const [portalBaseDomain, setPortalBaseDomain] = useState<string | null>(null);

  // Webhooks state
  const [autoDeploy, setAutoDeploy] = useState(true);
  const [savingAutoDeploy, setSavingAutoDeploy] = useState(false);
  const [showWebhookSecret, setShowWebhookSecret] = useState(false);
  const [copiedWebhookUrl, setCopiedWebhookUrl] = useState(false);
  const [copiedWebhookSecret, setCopiedWebhookSecret] = useState(false);
  const [rotatingSecret, setRotatingSecret] = useState(false);
  const [githubConnected, setGithubConnected] = useState(false);
  const [registeringWebhook, setRegisteringWebhook] = useState(false);
  const [webhookError, setWebhookError] = useState<string | null>(null);

  // Environment Variables state
  const [envRows, setEnvRows] = useState<EnvVarDraft[]>([]);
  const [envLoading, setEnvLoading] = useState(false);
  const [envSaving, setEnvSaving] = useState(false);
  const [envError, setEnvError] = useState<string | null>(null);

  // Persistent Volumes state
  const [volumes, setVolumes] = useState<VolumeMount[]>([]);
  const [savingVolumes, setSavingVolumes] = useState(false);
  const [volumesError, setVolumesError] = useState<string | null>(null);

  // Danger zone state
  const [confirmName, setConfirmName] = useState("");
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!project) return;
    setTab("domain");
    setCustomDomain(project.customDomain || "");
    setAutoDeploy(project.autoDeploy ?? true);
    setShowWebhookSecret(false);
    setWebhookError(null);
    setDomainError(null);
    setEnvError(null);
    setVolumes(Array.isArray(project.volumes) ? project.volumes : []);
    setVolumesError(null);
    setConfirmName("");

    let cancelled = false;
    setEnvLoading(true);
    api
      .getProjectEnv(project.id)
      .then((res) => {
        if (!cancelled) setEnvRows(toEnvVarDrafts(res.vars));
      })
      .catch((err) => {
        if (!cancelled) {
          setEnvError(err instanceof Error ? err.message : "Could not load environment variables.");
        }
      })
      .finally(() => {
        if (!cancelled) setEnvLoading(false);
      });

    api
      .getSettings()
      .then((s) => {
        if (!cancelled && s.config.baseDomain) setPortalBaseDomain(s.config.baseDomain);
      })
      .catch(() => undefined);

    api
      .getGitHubStatus()
      .then((gh) => {
        if (!cancelled) setGithubConnected(Boolean(gh.connected));
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [project]);

  if (!project) return null;

  const defaultSubdomainUrl = portalBaseDomain
    ? `https://${project.slug}.${portalBaseDomain}`
    : !project.customDomain && project.publicUrl
      ? project.publicUrl
      : `https://${project.slug}.sslip.io`;

  const webhookUrl = portalBaseDomain
    ? `https://${portalBaseDomain}/api/webhooks/github/${project.id}`
    : `${getApiBase()}/api/webhooks/github/${project.id}`;

  const toggleAutoDeploy = async () => {
    if (savingAutoDeploy) return;
    const next = !autoDeploy;
    setSavingAutoDeploy(true);
    setWebhookError(null);
    try {
      const updated = await api.updateProject(project.id, { autoDeploy: next });
      setAutoDeploy(updated.autoDeploy);
      onUpdated(updated);
      pushToast({
        type: "success",
        title: next ? "Auto-Deploy enabled" : "Auto-Deploy paused",
        message: next
          ? `Pushes to ${updated.branch} will automatically trigger a deployment.`
          : "GitHub push webhooks will be ignored until re-enabled.",
      });
    } catch (err) {
      setWebhookError(err instanceof Error ? err.message : "Could not update auto-deploy setting.");
    } finally {
      setSavingAutoDeploy(false);
    }
  };

  const rotateSecret = async () => {
    if (rotatingSecret) return;
    setRotatingSecret(true);
    setWebhookError(null);
    try {
      const res = await api.rotateWebhookSecret(project.id);
      if (res.project) onUpdated(res.project);
      pushToast({
        type: "success",
        title: "Webhook secret rotated",
        message: "Update the secret in your GitHub repository webhook settings.",
      });
    } catch (err) {
      setWebhookError(err instanceof Error ? err.message : "Could not rotate secret.");
    } finally {
      setRotatingSecret(false);
    }
  };

  const registerGitHubWebhook = async () => {
    if (registeringWebhook) return;
    setRegisteringWebhook(true);
    setWebhookError(null);
    try {
      const res = await api.registerProjectWebhook(project.id, { webhookUrl });
      pushToast({
        type: "success",
        title: res.updated ? "GitHub webhook updated" : "GitHub webhook connected",
        message: `Push events to ${project.branch} now auto-deploy to ${project.name}.`,
      });
    } catch (err) {
      setWebhookError(err instanceof Error ? err.message : "Could not register webhook on GitHub.");
    } finally {
      setRegisteringWebhook(false);
    }
  };

  const handleSaveDomain = async () => {
    if (savingDomain) return;
    setSavingDomain(true);
    setDomainError(null);
    try {
      const res = await api.updateProjectDomain(project.id, customDomain.trim() || null);
      onUpdated(res.project);
      pushToast({
        type: "success",
        title: res.project.customDomain ? "Custom domain saved" : "Custom domain cleared",
        message: res.project.customDomain
          ? `Live URL set to https://${res.project.customDomain} and synced to Caddy.`
          : `Reverted to ${defaultSubdomainUrl}.`,
      });
    } catch (err) {
      setDomainError(err instanceof Error ? err.message : "Could not save domain.");
    } finally {
      setSavingDomain(false);
    }
  };

  const handleSaveEnv = async () => {
    const validationErr = validateEnvVarDrafts(envRows);
    if (validationErr) {
      setEnvError(validationErr);
      return;
    }
    setEnvSaving(true);
    setEnvError(null);
    try {
      const payload = toEnvVarPayloads(envRows);
      const saved = await api.saveProjectEnv(project.id, payload);
      setEnvRows(toEnvVarDrafts(saved.vars));
      pushToast({
        type: "success",
        title: "Environment variables saved",
        message: "Redeploy this project to apply updated variables.",
      });
    } catch (err) {
      setEnvError(err instanceof Error ? err.message : "Could not save environment variables.");
    } finally {
      setEnvSaving(false);
    }
  };

  const handleSaveVolumes = async () => {
    if (savingVolumes) return;
    const cleaned: VolumeMount[] = [];
    for (const row of volumes) {
      const hostPath = row.hostPath.trim();
      const containerPath = row.containerPath.trim();
      if (!hostPath && !containerPath) continue;
      if (!hostPath || !containerPath) {
        setVolumesError("Both host path and container path are required for every mount.");
        return;
      }
      if (!containerPath.startsWith("/")) {
        setVolumesError("Container path must be an absolute path starting with '/'.");
        return;
      }
      cleaned.push({ hostPath, containerPath });
    }

    setSavingVolumes(true);
    setVolumesError(null);
    try {
      const updated = await api.updateProject(project.id, { volumes: cleaned });
      setVolumes(updated.volumes || cleaned);
      onUpdated(updated);
      pushToast({
        type: "success",
        title: "Volume mounts saved",
        message: "Redeploy this project to attach updated persistent storage.",
      });
    } catch (err) {
      setVolumesError(err instanceof Error ? err.message : "Could not save volume mounts.");
    } finally {
      setSavingVolumes(false);
    }
  };

  const handleDeleteProject = async () => {
    if (confirmName.trim() !== project.name || deleting) return;
    setDeleting(true);
    try {
      await api.deleteProject(project.id);
      pushToast({
        type: "success",
        title: "Project deleted",
        message: `${project.name}, its containers, and routes were removed.`,
      });
      onDeleted(project.id);
      onClose();
    } catch (err) {
      pushToast({
        type: "error",
        title: "Delete failed",
        message: err instanceof Error ? err.message : "Could not delete project.",
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <SlideOverDrawer
      open={Boolean(project)}
      onClose={onClose}
      labelledBy="project-settings-modal-title"
      className="max-w-[640px]"
    >
      <div className="flex h-full flex-col">
        <div className="flex items-start justify-between gap-4 border-b border-line bg-chrome px-6 py-4">
          <div className="min-w-0">
            <h2
              id="project-settings-modal-title"
              className="truncate text-[15px] font-semibold tracking-tight text-fg"
            >
              {project.name} Settings
            </h2>
            <p className="mt-1 truncate font-mono text-[11.5px] text-dim">{project.repoUrl}</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {onOpenFullDetails ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenFullDetails(project);
                }}
                className="btn-ghost h-8 px-2.5 text-[12px]"
              >
                Overview
                <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            ) : null}
            <button type="button" onClick={onClose} className="icon-btn h-8 w-8" aria-label="Close">
              <X className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Project settings sections"
          className="flex flex-wrap items-center gap-5 border-b border-line bg-chrome px-6"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "domain"}
            onClick={() => setTab("domain")}
            className={`relative -mb-px inline-flex h-10 items-center gap-1.5 border-b-2 text-[12px] font-medium transition-colors duration-150 ${
              tab === "domain"
                ? "border-[#fafafa] text-fg"
                : "border-transparent text-muted hover:text-fg"
            }`}
          >
            <Globe className="h-[15px] w-[15px]" strokeWidth={1.75} />
            Domain
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "env"}
            onClick={() => setTab("env")}
            className={`relative -mb-px inline-flex h-10 items-center gap-1.5 border-b-2 text-[12px] font-medium transition-colors duration-150 ${
              tab === "env"
                ? "border-[#fafafa] text-fg"
                : "border-transparent text-muted hover:text-fg"
            }`}
          >
            <KeyRound className="h-[15px] w-[15px]" strokeWidth={1.75} />
            Env
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "volumes"}
            onClick={() => setTab("volumes")}
            className={`relative -mb-px inline-flex h-10 items-center gap-1.5 border-b-2 text-[12px] font-medium transition-colors duration-150 ${
              tab === "volumes"
                ? "border-[#fafafa] text-fg"
                : "border-transparent text-muted hover:text-fg"
            }`}
          >
            <HardDrive className="h-[15px] w-[15px]" strokeWidth={1.75} />
            Volumes
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "webhooks"}
            onClick={() => setTab("webhooks")}
            className={`relative -mb-px inline-flex h-10 items-center gap-1.5 border-b-2 text-[12px] font-medium transition-colors duration-150 ${
              tab === "webhooks"
                ? "border-[#fafafa] text-fg"
                : "border-transparent text-muted hover:text-fg"
            }`}
          >
            <Webhook className="h-[15px] w-[15px]" strokeWidth={1.75} />
            Webhooks
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "danger"}
            onClick={() => setTab("danger")}
            className={`relative -mb-px inline-flex h-10 items-center gap-1.5 border-b-2 text-[12px] font-medium transition-colors duration-150 ${
              tab === "danger"
                ? "border-danger text-danger"
                : "border-transparent text-muted hover:text-danger"
            }`}
          >
            <AlertTriangle className="h-[15px] w-[15px]" strokeWidth={1.75} />
            Danger Zone
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
        {tab === "domain" ? (
          <div className="space-y-5">
            <div className="rounded-md border border-line bg-canvas p-3.5">
              <p className="text-[11px] font-medium text-muted">Default Subdomain URL</p>
              <a
                href={defaultSubdomainUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-1 inline-flex items-center gap-1 font-mono text-[12px] text-fg hover:underline"
              >
                {defaultSubdomainUrl}
                <ArrowUpRight className="h-3 w-3" />
              </a>
              <p className="mt-1 text-[11px] text-dim">
                Always provisioned automatically for your project.
              </p>
            </div>

            {domainError ? (
              <div className="flex items-start gap-2 rounded-md border border-danger/25 bg-danger/[0.06] px-3 py-2">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger" />
                <p className="text-[11.5px] text-danger/90">{domainError}</p>
              </div>
            ) : null}

            <div>
              <label htmlFor="settings-custom-domain" className="field-label">
                Custom Domain
              </label>
              <input
                id="settings-custom-domain"
                value={customDomain}
                onChange={(e) => {
                  setDomainError(null);
                  setCustomDomain(e.target.value);
                }}
                placeholder="e.g. aruu.duckdns.org"
                disabled={savingDomain}
                className="input-field font-mono text-[12.5px]"
                autoComplete="off"
                spellCheck={false}
              />
              <p className="field-hint">
                Point an A or CNAME record to your server IP, then save. Caddy provisions HTTPS
                immediately without rebuilding. Leave blank to remove.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-line pt-4">
              <button
                type="button"
                onClick={() => void handleSaveDomain()}
                disabled={savingDomain}
                className="btn-primary h-9 px-4"
              >
                {savingDomain ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                {savingDomain ? "Saving…" : "Save Domain"}
              </button>
            </div>
          </div>
        ) : null}

        {tab === "webhooks" ? (
          <div className="space-y-4">
            {webhookError ? (
              <div className="flex items-start gap-2 rounded-md border border-danger/25 bg-danger/[0.06] px-3 py-2">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger" />
                <p className="text-[11.5px] text-danger/90">{webhookError}</p>
              </div>
            ) : null}

            <div className="flex items-center justify-between gap-4 rounded-md border border-line bg-canvas px-4 py-3">
              <div>
                <p className="text-[12.5px] font-medium text-fg">Auto-Deploy on Push</p>
                <p className="mt-0.5 text-[11px] text-dim">
                  Trigger a build automatically on pushes to{" "}
                  <code className="font-mono text-muted">{project.branch || "main"}</code>.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={autoDeploy}
                disabled={savingAutoDeploy}
                onClick={() => void toggleAutoDeploy()}
                className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-150 disabled:opacity-50 ${
                  autoDeploy
                    ? "border-[#22c55e]/50 bg-[#22c55e]/20"
                    : "border-line-strong bg-raised"
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full transition-transform duration-150 ${
                    autoDeploy ? "translate-x-4 bg-[#22c55e]" : "translate-x-0.5 bg-dim"
                  }`}
                />
              </button>
            </div>

            <div>
              <p className="field-label">Webhook URL</p>
              <div className="flex items-center gap-2 rounded-md border border-line bg-raised pl-3 pr-1">
                <input
                  readOnly
                  value={webhookUrl}
                  aria-label="Webhook URL"
                  onClick={() => {
                    void navigator.clipboard.writeText(webhookUrl);
                    setCopiedWebhookUrl(true);
                    pushToast({ type: "success", title: "Copied", message: "Webhook URL copied." });
                    window.setTimeout(() => setCopiedWebhookUrl(false), 1_600);
                  }}
                  title="Click to copy Webhook URL"
                  className="h-9 min-w-0 flex-1 cursor-pointer bg-transparent font-mono text-[12px] text-muted outline-none hover:text-fg"
                />
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(webhookUrl);
                    setCopiedWebhookUrl(true);
                    pushToast({ type: "success", title: "Copied", message: "Webhook URL copied." });
                    window.setTimeout(() => setCopiedWebhookUrl(false), 1_600);
                  }}
                  className="btn-secondary h-7 px-2.5 text-[11px]"
                >
                  {copiedWebhookUrl ? (
                    <Check className="h-3.5 w-3.5 text-[#22c55e]" strokeWidth={1.75} />
                  ) : (
                    <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                  )}
                  {copiedWebhookUrl ? "Copied" : "Copy"}
                </button>
              </div>
            </div>

            <div>
              <p className="field-label">Webhook Secret</p>
              <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-line bg-raised py-1 pl-3 pr-1.5">
                <code className="min-w-0 flex-1 truncate font-mono text-[12px] text-fg">
                  {project.webhookSecret
                    ? showWebhookSecret
                      ? project.webhookSecret
                      : "•".repeat(28)
                    : "Not generated"}
                </code>
                <button
                  type="button"
                  onClick={() => setShowWebhookSecret((v) => !v)}
                  className="icon-btn h-7 w-7"
                  title={showWebhookSecret ? "Hide secret" : "Reveal secret"}
                  aria-label={showWebhookSecret ? "Hide secret" : "Reveal secret"}
                >
                  {showWebhookSecret ? (
                    <EyeOff className="h-3.5 w-3.5" strokeWidth={1.75} />
                  ) : (
                    <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
                  )}
                </button>
                <button
                  type="button"
                  disabled={!project.webhookSecret}
                  onClick={() => {
                    if (!project.webhookSecret) return;
                    void navigator.clipboard.writeText(project.webhookSecret);
                    setCopiedWebhookSecret(true);
                    pushToast({ type: "success", title: "Copied", message: "Webhook secret copied." });
                    window.setTimeout(() => setCopiedWebhookSecret(false), 1_600);
                  }}
                  className="btn-secondary h-7 px-2.5 text-[11px]"
                >
                  {copiedWebhookSecret ? (
                    <Check className="h-3.5 w-3.5 text-[#22c55e]" strokeWidth={1.75} />
                  ) : (
                    <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                  )}
                  {copiedWebhookSecret ? "Copied" : "Copy"}
                </button>
                <button
                  type="button"
                  onClick={() => void rotateSecret()}
                  disabled={rotatingSecret}
                  className="btn-ghost h-7 px-2 text-[11px]"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${rotatingSecret ? "animate-spin" : ""}`} strokeWidth={1.75} />
                  Rotate
                </button>
              </div>
              <p className="field-hint">
                In GitHub → Settings → Webhooks, choose{" "}
                <code className="font-mono text-muted">application/json</code>, paste the URL &amp;
                secret, and select <code className="font-mono text-muted">Just the push event</code>.
              </p>
            </div>

            {githubConnected ? (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
                <p className="text-[11.5px] text-dim">
                  Register this webhook directly via your connected GitHub account.
                </p>
                <button
                  type="button"
                  onClick={() => void registerGitHubWebhook()}
                  disabled={registeringWebhook}
                  className="btn-primary h-8 px-3.5 text-[12px]"
                >
                  {registeringWebhook ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                  ) : (
                    <Github className="h-3.5 w-3.5" strokeWidth={1.75} />
                  )}
                  {registeringWebhook ? "Connecting…" : "Auto-Connect to GitHub"}
                </button>
              </div>
            ) : null}
          </div>
        ) : null}

        {tab === "env" ? (
          <div className="space-y-4">
            {envError ? (
              <div className="flex items-start gap-2 rounded-md border border-danger/25 bg-danger/[0.06] px-3 py-2">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger" />
                <p className="text-[11.5px] text-danger/90">{envError}</p>
              </div>
            ) : null}

            {envLoading ? (
              <div className="flex items-center justify-center gap-2 py-10 text-[12px] text-muted">
                <Loader2 className="h-4 w-4 animate-spin text-accent" />
                Loading environment variables…
              </div>
            ) : (
              <EnvVarsEditor
                rows={envRows}
                onChange={(next) => {
                  setEnvRows(next);
                  setEnvError(null);
                }}
                disabled={envSaving}
              />
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
              <p className="text-[11px] text-dim">Redeploy after saving to apply changes.</p>
              <button
                type="button"
                onClick={() => void handleSaveEnv()}
                disabled={envSaving || envLoading}
                className="btn-primary h-9 px-4"
              >
                {envSaving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                {envSaving ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        ) : null}

        {tab === "volumes" ? (
          <div className="space-y-4">
            <p className="text-[12px] leading-5 text-muted">
              Persist SQLite databases, uploads, or generated files across container rebuilds using
              Docker <code className="font-mono text-fg">-v</code> bind mounts.
            </p>

            {volumesError ? (
              <div className="flex items-start gap-2 rounded-md border border-danger/25 bg-danger/[0.06] px-3 py-2">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger" />
                <p className="text-[11.5px] text-danger/90">{volumesError}</p>
              </div>
            ) : null}

            <div className="space-y-2">
              {volumes.length === 0 ? (
                <div className="rounded-md border border-dashed border-line bg-canvas px-4 py-6 text-center text-[12px] text-dim">
                  No persistent volume mounts configured.
                </div>
              ) : (
                volumes.map((mount, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 gap-2 rounded-md border border-line bg-canvas p-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
                  >
                    <input
                      value={mount.hostPath}
                      onChange={(e) => {
                        setVolumesError(null);
                        setVolumes((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, hostPath: e.target.value } : row)),
                        );
                      }}
                      placeholder="Host path (e.g. /home/ubuntu/data)"
                      className="input-field h-8 font-mono text-[11.5px]"
                      disabled={savingVolumes}
                    />
                    <input
                      value={mount.containerPath}
                      onChange={(e) => {
                        setVolumesError(null);
                        setVolumes((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, containerPath: e.target.value } : row,
                          ),
                        );
                      }}
                      placeholder="Container path (e.g. /app/data)"
                      className="input-field h-8 font-mono text-[11.5px]"
                      disabled={savingVolumes}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setVolumesError(null);
                        setVolumes((prev) => prev.filter((_, i) => i !== idx));
                      }}
                      disabled={savingVolumes}
                      className="icon-btn h-8 w-8 justify-self-end text-dim hover:text-[#ef4444]"
                      aria-label="Remove volume mount"
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
              <button
                type="button"
                onClick={() =>
                  setVolumes((prev) => [...prev, { hostPath: "", containerPath: "/app/data" }])
                }
                disabled={savingVolumes}
                className="btn-secondary h-8 px-3 text-[12px]"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                Add Volume
              </button>

              <button
                type="button"
                onClick={() => void handleSaveVolumes()}
                disabled={savingVolumes}
                className="btn-primary h-9 px-4"
              >
                {savingVolumes ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                ) : (
                  <Save className="h-3.5 w-3.5" strokeWidth={1.75} />
                )}
                {savingVolumes ? "Saving…" : "Save Volumes"}
              </button>
            </div>
          </div>
        ) : null}

        {tab === "danger" ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-red-500/25 bg-red-500/[0.03] p-4">
              <h3 className="text-[13px] font-semibold tracking-tight text-[#ef4444]">Delete Project</h3>
              <p className="mt-1 text-[12px] leading-5 text-muted">
                This stops and removes the Docker container, deletes all build logs, environment
                variables, workspace files, and unregisters its Caddy domain routes.
              </p>

              <div className="mt-4">
                <label htmlFor="delete-confirm-input" className="field-label">
                  Type <code className="font-mono text-fg">{project.name}</code> to confirm
                </label>
                <input
                  id="delete-confirm-input"
                  value={confirmName}
                  onChange={(e) => setConfirmName(e.target.value)}
                  placeholder={project.name}
                  className="input-field font-mono text-[12px]"
                  autoComplete="off"
                />
                <p className="field-hint">This action cannot be undone.</p>
              </div>

              <div className="mt-4 flex justify-end">
                <button
                  type="button"
                  onClick={() => void handleDeleteProject()}
                  disabled={confirmName.trim() !== project.name || deleting}
                  className="inline-flex h-9 items-center gap-1.5 rounded-md border border-danger/40 bg-danger/20 px-4 text-[12px] font-medium text-danger transition hover:bg-danger/30 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {deleting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                  {deleting ? "Deleting…" : "Delete Project"}
                </button>
              </div>
            </div>
          </div>
        ) : null}
        </div>
      </div>
    </SlideOverDrawer>
  );
}

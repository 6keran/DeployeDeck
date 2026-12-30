"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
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
  Server,
  ShieldCheck,
  Trash2,
  Webhook,
  X,
} from "lucide-react";
import { api, getApiBase } from "@/lib/api";
import type { DomainVerifyResponse, Project, ProjectDomain, VolumeMount } from "@/lib/types";
import DockerfileTemplatePicker from "./dockerfile-template-picker";
import { Modal } from "./modal";
import NotificationWebhooksPanel from "./notification-webhooks-panel";
import { useToast } from "./toast-provider";

export default function ProjectSettingsTab({
  project,
  onUpdated,
  onDeleted,
}: {
  project: Project;
  onUpdated: (project: Project) => void;
  onDeleted: (projectId: number) => void;
}) {
  const { pushToast } = useToast();

  // Core settings form
  const [name, setName] = useState(project.name);
  const [branch, setBranch] = useState(project.branch);
  const [customDomain, setCustomDomain] = useState(project.customDomain || "");
  const [rootDir, setRootDir] = useState(project.rootDir || ".");
  const [dockerfilePath, setDockerfilePath] = useState(project.dockerfilePath || "Dockerfile");
  const [hostPort, setHostPort] = useState(project.hostPort ? String(project.hostPort) : "");
  const [containerPort, setContainerPort] = useState(String(project.containerPort));
  const [testCommand, setTestCommand] = useState(project.testCommand || "");
  const [dockerImage, setDockerImage] = useState(project.dockerImage || "");
  const [restartPolicy, setRestartPolicy] = useState(project.restartPolicy || "unless-stopped");
  const [useBuildCache, setUseBuildCache] = useState(project.useBuildCache);
  const [healthCheckPath, setHealthCheckPath] = useState(project.healthCheckPath || "/");
  const [healthCheckTimeout, setHealthCheckTimeout] = useState(
    String(project.healthCheckTimeout || 30),
  );
  const [customDockerfile, setCustomDockerfile] = useState(project.customDockerfile || "");
  const [volumes, setVolumes] = useState<VolumeMount[]>(
    Array.isArray(project.volumes) ? project.volumes : [],
  );
  const [saving, setSaving] = useState(false);
  const [savingOverride, setSavingOverride] = useState(false);

  // Webhook secret
  const [showSecret, setShowSecret] = useState(false);
  const [copiedWebhookUrl, setCopiedWebhookUrl] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [rotatingSecret, setRotatingSecret] = useState(false);
  const [autoDeploy, setAutoDeploy] = useState(project.autoDeploy ?? true);
  const [savingAutoDeploy, setSavingAutoDeploy] = useState(false);
  const [githubConnected, setGithubConnected] = useState(false);
  const [registeringWebhook, setRegisteringWebhook] = useState(false);
  const [portalBaseDomain, setPortalBaseDomain] = useState<string | null>(null);

  // Custom domains
  const [domains, setDomains] = useState<ProjectDomain[]>([]);
  const [domainsLoading, setDomainsLoading] = useState(true);
  const [newDomain, setNewDomain] = useState("");
  const [addingDomain, setAddingDomain] = useState(false);
  const [verifyingDomainId, setVerifyingDomainId] = useState<number | null>(null);
  const [verifyResults, setVerifyResults] = useState<Record<number, DomainVerifyResponse>>({});
  const [proxyDomain, setProxyDomain] = useState<ProjectDomain | null>(null);
  const [proxyMode, setProxyMode] = useState<"nginx" | "caddy">("nginx");
  const [copiedProxyConfig, setCopiedProxyConfig] = useState(false);

  // Delete confirmation modal
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirmName, setDeleteConfirmName] = useState("");
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setName(project.name);
    setBranch(project.branch);
    setCustomDomain(project.customDomain || "");
    setRootDir(project.rootDir || ".");
    setDockerfilePath(project.dockerfilePath || "Dockerfile");
    setHostPort(project.hostPort ? String(project.hostPort) : "");
    setContainerPort(String(project.containerPort));
    setTestCommand(project.testCommand || "");
    setDockerImage(project.dockerImage || "");
    setRestartPolicy(project.restartPolicy || "unless-stopped");
    setUseBuildCache(project.useBuildCache);
    setHealthCheckPath(project.healthCheckPath || "/");
    setHealthCheckTimeout(String(project.healthCheckTimeout || 30));
    setCustomDockerfile(project.customDockerfile || "");
    setVolumes(Array.isArray(project.volumes) ? project.volumes : []);
    setAutoDeploy(project.autoDeploy ?? true);
  }, [project]);

  const loadDomains = useCallback(async () => {
    setDomainsLoading(true);
    try {
      const list = await api.getProjectDomains(project.id);
      setDomains(list);
    } catch {
      // Non-fatal if empty.
    } finally {
      setDomainsLoading(false);
    }
  }, [project.id]);

  useEffect(() => {
    void loadDomains();
    api
      .getGitHubStatus()
      .then((gh) => setGithubConnected(Boolean(gh.connected)))
      .catch(() => undefined);
    api
      .getSettings()
      .then((s) => {
        if (s.config.baseDomain) setPortalBaseDomain(s.config.baseDomain);
      })
      .catch(() => undefined);
  }, [loadDomains]);

  const saveSettings = async (event: FormEvent) => {
    event.preventDefault();
    const cleanedVolumes: VolumeMount[] = [];
    for (const row of volumes) {
      const host = row.hostPath.trim();
      const target = row.containerPath.trim();
      if (!host && !target) continue;
      if (!host || !target) {
        pushToast({
          type: "error",
          title: "Invalid volume mount",
          message: "Both host path and container path are required.",
        });
        return;
      }
      cleanedVolumes.push({ hostPath: host, containerPath: target });
    }

    setSaving(true);
    try {
      const updated = await api.updateProject(project.id, {
        name: name.trim(),
        branch: branch.trim(),
        customDomain: customDomain.trim() ? customDomain.trim() : null,
        rootDir: rootDir.trim() || ".",
        dockerfilePath: dockerfilePath.trim() || "Dockerfile",
        hostPort: hostPort.trim() ? Number(hostPort) : null,
        containerPort: Number(containerPort),
        testCommand: testCommand.trim(),
        dockerImage: dockerImage.trim(),
        restartPolicy,
        useBuildCache,
        healthCheckPath: healthCheckPath.trim() || "/",
        healthCheckTimeout: Number(healthCheckTimeout) || 30,
        customDockerfile: customDockerfile.trim() ? customDockerfile.trim() : null,
        volumes: cleanedVolumes,
      });
      onUpdated(updated);
      pushToast({
        type: "success",
        title: "Settings saved",
        message: "Redeploy to apply build or runtime changes.",
      });
    } catch (err) {
      pushToast({
        type: "error",
        title: "Could not save settings",
        message: err instanceof Error ? err.message : "Validation error.",
      });
    } finally {
      setSaving(false);
    }
  };

  const saveDockerfileOverride = async () => {
    setSavingOverride(true);
    try {
      const updated = await api.updateProject(project.id, {
        containerPort: Number(containerPort) || project.containerPort,
        customDockerfile: customDockerfile.trim() ? customDockerfile.trim() : null,
      });
      onUpdated(updated);
      pushToast({
        type: "success",
        title: updated.customDockerfile
          ? "Custom Dockerfile override saved"
          : "Reverted to Auto-Detect",
        message: "Redeploy to build using the updated Dockerfile configuration.",
      });
    } catch (err) {
      pushToast({
        type: "error",
        title: "Could not save Dockerfile override",
        message: err instanceof Error ? err.message : "Validation error.",
      });
    } finally {
      setSavingOverride(false);
    }
  };

  const rotateSecret = async () => {
    setRotatingSecret(true);
    try {
      const res = await api.rotateWebhookSecret(project.id);
      if (res.project) onUpdated(res.project);
      pushToast({
        type: "success",
        title: "Webhook secret rotated",
        message: "Update the secret in your GitHub repository webhook settings.",
      });
    } catch (err) {
      pushToast({
        type: "error",
        title: "Could not rotate secret",
        message: err instanceof Error ? err.message : "Unexpected error.",
      });
    } finally {
      setRotatingSecret(false);
    }
  };

  const addDomain = async (event: FormEvent) => {
    event.preventDefault();
    if (!newDomain.trim()) return;
    setAddingDomain(true);
    try {
      const created = await api.addProjectDomain(project.id, {
        domain: newDomain.trim(),
        sslEnabled: true,
      });
      setDomains((current) => [created, ...current]);
      setNewDomain("");
      pushToast({
        type: "success",
        title: "Domain attached",
        message: created.domain,
      });
    } catch (err) {
      pushToast({
        type: "error",
        title: "Could not add domain",
        message: err instanceof Error ? err.message : "Invalid domain.",
      });
    } finally {
      setAddingDomain(false);
    }
  };

  const verifyDomain = async (domain: ProjectDomain) => {
    setVerifyingDomainId(domain.id);
    try {
      const res = await api.verifyProjectDomain(project.id, domain.id);
      setVerifyResults((current) => ({ ...current, [domain.id]: res }));
    } catch (err) {
      pushToast({
        type: "error",
        title: "DNS check failed",
        message: err instanceof Error ? err.message : "Lookup error.",
      });
    } finally {
      setVerifyingDomainId(null);
    }
  };

  const removeDomain = async (domain: ProjectDomain) => {
    try {
      await api.deleteProjectDomain(project.id, domain.id);
      setDomains((current) => current.filter((d) => d.id !== domain.id));
      pushToast({ type: "info", title: "Domain removed", message: domain.domain });
    } catch (err) {
      pushToast({
        type: "error",
        title: "Could not remove domain",
        message: err instanceof Error ? err.message : "Unexpected error.",
      });
    }
  };

  const handleDeleteProject = async () => {
    if (deleteConfirmName.trim() !== project.name) return;
    setDeleting(true);
    try {
      await api.deleteProject(project.id);
      pushToast({
        type: "success",
        title: "Project deleted",
        message: `${project.name} and its containers/images were removed.`,
      });
      setDeleteOpen(false);
      onDeleted(project.id);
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

  const toggleAutoDeploy = async () => {
    if (savingAutoDeploy) return;
    const next = !autoDeploy;
    setSavingAutoDeploy(true);
    try {
      const updated = await api.updateProject(project.id, { autoDeploy: next });
      setAutoDeploy(updated.autoDeploy);
      onUpdated(updated);
      pushToast({
        type: "success",
        title: next ? "Auto-Deploy enabled" : "Auto-Deploy disabled",
        message: next
          ? `Pushes to ${updated.branch} will automatically deploy.`
          : "GitHub push webhooks will be ignored until re-enabled.",
      });
    } catch (err) {
      pushToast({
        type: "error",
        title: "Could not update Auto-Deploy",
        message: err instanceof Error ? err.message : "Unexpected error.",
      });
    } finally {
      setSavingAutoDeploy(false);
    }
  };

  const registerGitHubWebhook = async () => {
    if (registeringWebhook) return;
    setRegisteringWebhook(true);
    try {
      const res = await api.registerProjectWebhook(project.id, { webhookUrl });
      pushToast({
        type: "success",
        title: res.updated ? "GitHub webhook updated" : "GitHub webhook connected",
        message: `Registered ${res.webhookUrl} on GitHub.`,
      });
    } catch (err) {
      pushToast({
        type: "error",
        title: "Could not register webhook",
        message: err instanceof Error ? err.message : "Unexpected error.",
      });
    } finally {
      setRegisteringWebhook(false);
    }
  };

  const webhookUrl = portalBaseDomain
    ? `https://${portalBaseDomain}/api/webhooks/github/${project.id}`
    : `${getApiBase()}/api/webhooks/github/${project.id}`;
  const activeHostPort = project.currentHostPort || project.hostPort || 8001;

  const nginxConfig = proxyDomain
    ? `server {
    listen 80;
    server_name ${proxyDomain.domain};

    location / {
        proxy_pass http://127.0.0.1:${activeHostPort};
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
# Enable HTTPS with Certbot:
# sudo certbot --nginx -d ${proxyDomain.domain}`
    : "";

  const caddyConfig = proxyDomain
    ? `${proxyDomain.domain} {
    reverse_proxy 127.0.0.1:${activeHostPort}
}`
    : "";

  const activeProxyText = proxyMode === "nginx" ? nginxConfig : caddyConfig;

  return (
    <div className="space-y-6">
      <form onSubmit={(e) => void saveSettings(e)} className="panel overflow-hidden">
        <div className="panel-header">
          <div>
            <h3 className="panel-title">Build & Runtime Configuration</h3>
            <p className="panel-caption mt-0.5">
              Customize repository paths, port bindings, health checks and restart policies.
            </p>
          </div>
          <Server className="h-4 w-4 text-dim" />
        </div>

        <div className="space-y-4 p-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="field-label">Project Name</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="input-field"
              />
            </div>
            <div>
              <label className="field-label">Git Branch</label>
              <input
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                required
                className="input-field font-mono text-[12px]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="field-label">Custom Domain (Primary Live URL — optional)</label>
              <input
                value={customDomain}
                onChange={(e) => setCustomDomain(e.target.value)}
                placeholder="e.g. aruu.duckdns.org"
                className="input-field font-mono text-[12px]"
              />
            </div>
            <div>
              <label className="field-label">Root Directory</label>
              <input
                value={rootDir}
                onChange={(e) => setRootDir(e.target.value)}
                placeholder="."
                className="input-field font-mono text-[12px]"
              />
            </div>
            <div>
              <label className="field-label">Dockerfile Path</label>
              <input
                value={dockerfilePath}
                onChange={(e) => setDockerfilePath(e.target.value)}
                placeholder="Dockerfile"
                className="input-field font-mono text-[12px]"
              />
            </div>
            <div>
              <label className="field-label">Host Port (blank = auto)</label>
              <input
                type="number"
                min={1}
                max={65535}
                value={hostPort}
                onChange={(e) => setHostPort(e.target.value)}
                placeholder="Auto (8001–8010)"
                className="input-field font-mono text-[12px]"
              />
            </div>
            <div>
              <label className="field-label">Container Port</label>
              <input
                type="number"
                min={1}
                max={65535}
                value={containerPort}
                onChange={(e) => setContainerPort(e.target.value)}
                required
                className="input-field font-mono text-[12px]"
              />
            </div>
            <div>
              <label className="field-label">Health Check Path</label>
              <input
                value={healthCheckPath}
                onChange={(e) => setHealthCheckPath(e.target.value)}
                placeholder="/"
                className="input-field font-mono text-[12px]"
              />
            </div>
            <div>
              <label className="field-label">Health Check Timeout (seconds)</label>
              <input
                type="number"
                min={5}
                max={300}
                value={healthCheckTimeout}
                onChange={(e) => setHealthCheckTimeout(e.target.value)}
                className="input-field font-mono text-[12px]"
              />
            </div>
            <div>
              <label className="field-label">Test Command (optional)</label>
              <input
                value={testCommand}
                onChange={(e) => setTestCommand(e.target.value)}
                placeholder="npm test"
                className="input-field font-mono text-[12px]"
              />
            </div>
            <div>
              <label className="field-label">Docker Hub Image (optional)</label>
              <input
                value={dockerImage}
                onChange={(e) => setDockerImage(e.target.value)}
                placeholder="username/app"
                className="input-field font-mono text-[12px]"
              />
            </div>
            <div>
              <label className="field-label">Restart Policy</label>
              <select
                value={restartPolicy}
                onChange={(e) => setRestartPolicy(e.target.value)}
                className="input-field text-[12px]"
              >
                <option value="unless-stopped">unless-stopped (recommended for EC2)</option>
                <option value="always">always</option>
                <option value="on-failure">on-failure</option>
                <option value="no">no</option>
              </select>
            </div>
            <div className="flex items-end pb-1">
              <label className="inline-flex cursor-pointer items-center gap-2.5 rounded-md border border-line bg-[#0a0b0d] px-3 py-2 text-[11.5px] text-fg">
                <input
                  type="checkbox"
                  checked={useBuildCache}
                  onChange={(e) => setUseBuildCache(e.target.checked)}
                  className="accent-accent"
                />
                <span>Use Docker build cache</span>
              </label>
            </div>
          </div>

          <div className="border-t border-line pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <HardDrive className="h-4 w-4 text-dim" strokeWidth={1.75} />
                <div>
                  <h4 className="text-[12px] font-medium text-fg">Persistent Volumes</h4>
                  <p className="text-[11px] text-dim">
                    Bind host directories into the container (`-v host:container`) so files survive rebuilds.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  setVolumes((prev) => [...prev, { hostPath: "", containerPath: "/app/data" }])
                }
                className="btn-secondary h-7 px-2.5 text-[11px]"
              >
                <Plus className="h-3 w-3" strokeWidth={1.75} />
                Add Volume
              </button>
            </div>

            {volumes.length > 0 ? (
              <div className="mt-3 space-y-2">
                {volumes.map((mount, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
                  >
                    <input
                      value={mount.hostPath}
                      onChange={(e) =>
                        setVolumes((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, hostPath: e.target.value } : row)),
                        )
                      }
                      placeholder="/home/ubuntu/app-data"
                      className="input-field h-8 font-mono text-[11.5px]"
                    />
                    <input
                      value={mount.containerPath}
                      onChange={(e) =>
                        setVolumes((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, containerPath: e.target.value } : row,
                          ),
                        )
                      }
                      placeholder="/app/data"
                      className="input-field h-8 font-mono text-[11.5px]"
                    />
                    <button
                      type="button"
                      onClick={() => setVolumes((prev) => prev.filter((_, i) => i !== idx))}
                      className="icon-btn h-8 w-8 justify-self-end text-dim hover:text-[#ef4444]"
                      aria-label="Remove volume"
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          <div className="border-t border-line pt-4">
            <DockerfileTemplatePicker
              customDockerfile={customDockerfile}
              onChangeCustomDockerfile={setCustomDockerfile}
              onSuggestedPort={(suggestedPort) => setContainerPort(String(suggestedPort))}
              onSaveOverride={() => void saveDockerfileOverride()}
              savingOverride={savingOverride}
              disabled={saving || savingOverride}
            />
          </div>

          <div className="flex justify-end border-t border-line pt-3">
            <button type="submit" disabled={saving} className="btn-primary h-8 px-3.5 text-[11.5px]">
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              {saving ? "Saving…" : "Save settings"}
            </button>
          </div>
        </div>
      </form>

      <section className="panel overflow-hidden">
        <div className="panel-header">
          <div>
            <h3 className="panel-title">Auto-Deploy GitHub Webhook</h3>
            <p className="panel-caption mt-0.5">
              Verified via <code className="font-mono">X-Hub-Signature-256</code> on branch pushes.
            </p>
          </div>
          <Webhook className="h-4 w-4 text-dim" />
        </div>

        <div className="space-y-3.5 p-4">
          <div className="flex items-center justify-between gap-4 rounded-md border border-line bg-[#0a0b0d] px-3.5 py-2.5">
            <div>
              <p className="text-[12px] font-medium text-fg">Auto-Deploy on Push</p>
              <p className="text-[10.5px] text-dim">
                Automatically deploy when commits are pushed to{" "}
                <code className="font-mono text-muted">{project.branch}</code>.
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
                  ? "border-accent/40 bg-accent/25"
                  : "border-line-strong bg-raised"
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 rounded-full transition-transform duration-150 ${
                  autoDeploy ? "translate-x-4 bg-accent" : "translate-x-0.5 bg-dim"
                }`}
              />
            </button>
          </div>

          <div>
            <p className="field-label">Payload URL</p>
            <div className="flex items-center gap-2 rounded-md border border-line bg-[#0a0b0d] pl-3 pr-1">
              <code
                onClick={() => {
                  void navigator.clipboard.writeText(webhookUrl);
                  setCopiedWebhookUrl(true);
                  window.setTimeout(() => setCopiedWebhookUrl(false), 1_600);
                }}
                title="Click to copy Webhook URL"
                className="min-w-0 flex-1 cursor-pointer truncate font-mono text-[11px] text-muted hover:text-fg"
              >
                {webhookUrl}
              </code>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(webhookUrl);
                  setCopiedWebhookUrl(true);
                  window.setTimeout(() => setCopiedWebhookUrl(false), 1_600);
                }}
                className="btn-secondary h-7 px-2.5 text-[10.5px]"
              >
                {copiedWebhookUrl ? <Check className="h-3 w-3 text-accent" /> : <Copy className="h-3 w-3" />}
                {copiedWebhookUrl ? "Copied!" : "Copy Webhook URL"}
              </button>
            </div>
          </div>

          <div>
            <p className="field-label">Webhook Secret</p>
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-line bg-[#0a0b0d] pl-3 pr-1.5 py-1">
              <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-fg">
                {project.webhookSecret
                  ? showSecret
                    ? project.webhookSecret
                    : "•".repeat(28)
                  : "Not generated"}
              </code>
              <button
                type="button"
                onClick={() => setShowSecret((v) => !v)}
                className="icon-btn h-7 w-7"
                title={showSecret ? "Hide secret" : "Reveal secret"}
              >
                {showSecret ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                disabled={!project.webhookSecret}
                onClick={() => {
                  if (!project.webhookSecret) return;
                  void navigator.clipboard.writeText(project.webhookSecret);
                  setCopiedSecret(true);
                  window.setTimeout(() => setCopiedSecret(false), 1_600);
                }}
                className="btn-secondary h-7 px-2.5 text-[10.5px]"
              >
                {copiedSecret ? <Check className="h-3 w-3 text-accent" /> : <KeyRound className="h-3 w-3" />}
                {copiedSecret ? "Copied!" : "Copy Secret"}
              </button>
              <button
                type="button"
                onClick={() => void rotateSecret()}
                disabled={rotatingSecret}
                className="btn-ghost h-7 px-2 text-[10.5px]"
              >
                <RefreshCw className={`h-3 w-3 ${rotatingSecret ? "animate-spin" : ""}`} />
                Rotate
              </button>
            </div>
            <p className="field-hint">
              In GitHub Repository → Settings → Webhooks, choose <code className="font-mono text-muted">application/json</code>, paste the secret above, and subscribe to <code className="font-mono text-muted">push</code> events.
            </p>
          </div>

          {githubConnected ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
              <p className="text-[11px] text-dim">
                Create or update this repository webhook automatically using GitHub OAuth.
              </p>
              <button
                type="button"
                onClick={() => void registerGitHubWebhook()}
                disabled={registeringWebhook}
                className="btn-secondary h-8 px-3 text-[11.5px]"
              >
                {registeringWebhook ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Github className="h-3.5 w-3.5" />
                )}
                {registeringWebhook ? "Connecting…" : "Auto-Connect to GitHub"}
              </button>
            </div>
          ) : null}
        </div>
      </section>

      <section className="panel overflow-hidden">
        <div className="panel-header">
          <div>
            <h3 className="panel-title">Custom Domains & Reverse Proxy</h3>
            <p className="panel-caption mt-0.5">
              Attach domains, check DNS A-records, and generate Nginx/Caddy configs.
            </p>
          </div>
          <Globe className="h-4 w-4 text-dim" />
        </div>

        <div className="space-y-4 p-4">
          <form onSubmit={(e) => void addDomain(e)} className="flex flex-col gap-2 sm:flex-row">
            <input
              value={newDomain}
              onChange={(e) => setNewDomain(e.target.value)}
              placeholder="app.yourdomain.com"
              className="input-field h-8 flex-1 font-mono text-[11.5px]"
            />
            <button type="submit" disabled={addingDomain || !newDomain.trim()} className="btn-primary h-8 px-3 text-[11px]">
              {addingDomain ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />}
              Attach domain
            </button>
          </form>

          {domainsLoading ? (
            <div className="skeleton h-10 w-full" />
          ) : domains.length === 0 ? (
            <p className="rounded-md border border-dashed border-line bg-[#0a0b0d] px-3 py-3 text-[11px] text-dim">
              No custom domains attached yet.
            </p>
          ) : (
            <div className="divide-y divide-line rounded-md border border-line bg-[#0a0b0d]">
              {domains.map((dom) => {
                const verify = verifyResults[dom.id];
                return (
                  <div key={dom.id} className="space-y-2 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[12px] font-medium text-fg">{dom.domain}</span>
                        {dom.sslEnabled ? (
                          <span className="inline-flex items-center gap-1 rounded border border-accent/20 bg-accent/[0.08] px-1.5 py-0.5 text-[9.5px] text-accent">
                            <ShieldCheck className="h-2.5 w-2.5" />
                            HTTPS
                          </span>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void verifyDomain(dom)}
                          disabled={verifyingDomainId === dom.id}
                          className="btn-secondary h-7 px-2.5 text-[10.5px]"
                        >
                          {verifyingDomainId === dom.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <RefreshCw className="h-3 w-3" />
                          )}
                          Verify DNS
                        </button>
                        <button
                          type="button"
                          onClick={() => setProxyDomain(dom)}
                          className="btn-secondary h-7 px-2.5 text-[10.5px]"
                        >
                          Generate Nginx / Caddy Config
                        </button>
                        <button
                          type="button"
                          onClick={() => void removeDomain(dom)}
                          className="icon-btn h-7 w-7 hover:border-danger/30 hover:text-danger"
                          aria-label={`Remove ${dom.domain}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {verify ? (
                      <div
                        className={`rounded border px-2.5 py-1.5 text-[10.5px] ${
                          verify.matchesServer
                            ? "border-accent/20 bg-accent/[0.06] text-accent"
                            : "border-warn/20 bg-warn/[0.06] text-warn"
                        }`}
                      >
                        {verify.error
                          ? `DNS lookup failed: ${verify.error}`
                          : verify.matchesServer
                            ? `Verified: ${verify.domain} resolves to ${verify.resolvedIps.join(", ")} (matches server IP ${verify.serverPublicIp}).`
                            : `Pending: ${verify.domain} resolves to ${verify.resolvedIps.join(", ") || "none"} (expected ${verify.serverPublicIp || "server public IP"}).`}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <NotificationWebhooksPanel
        projectId={project.id}
        title="Project Notification Webhooks"
        description={`Optional alerts scoped specifically to ${project.name}.`}
      />

      <section className="overflow-hidden rounded-lg border border-danger/25 bg-danger/[0.03]">
        <div className="border-b border-danger/20 px-4 py-3">
          <h3 className="text-[12.5px] font-medium text-danger">Danger Zone</h3>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-4 p-4">
          <div>
            <p className="text-[12px] font-medium text-fg">Delete {project.name}</p>
            <p className="mt-0.5 text-[11px] text-muted">
              Stops containers, deletes Docker images, removes <code className="font-mono">data/envs/project-{project.id}.env</code>, and wipes database records.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setDeleteConfirmName("");
              setDeleteOpen(true);
            }}
            className="btn-danger h-8 px-3 text-[11.5px]"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete Project
          </button>
        </div>
      </section>

      <Modal
        open={proxyDomain !== null}
        onClose={() => setProxyDomain(null)}
        labelledBy="proxy-config-title"
        className="max-w-[640px] overflow-hidden rounded-lg border border-line bg-panel shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
      >
        {proxyDomain ? (
          <div>
            <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
              <div>
                <h2 id="proxy-config-title" className="text-[14px] font-medium text-fg">
                  Reverse Proxy Config — {proxyDomain.domain}
                </h2>
                <p className="mt-0.5 text-[11.5px] text-dim">
                  Routes traffic to <code className="font-mono text-fg">127.0.0.1:{activeHostPort}</code>
                </p>
              </div>
              <button type="button" onClick={() => setProxyDomain(null)} className="icon-btn h-7 w-7">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="space-y-3 p-5">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex rounded-md border border-line bg-[#050507] p-0.5">
                  {(["nginx", "caddy"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setProxyMode(mode)}
                      className={`h-7 rounded px-3 text-[11px] font-medium capitalize transition ${
                        proxyMode === mode ? "bg-raised text-fg" : "text-muted hover:text-fg"
                      }`}
                    >
                      {mode === "nginx" ? "Nginx + Certbot" : "Caddy (Auto HTTPS)"}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(activeProxyText);
                    setCopiedProxyConfig(true);
                    window.setTimeout(() => setCopiedProxyConfig(false), 1_600);
                  }}
                  className="btn-secondary h-7 px-2.5 text-[11px]"
                >
                  {copiedProxyConfig ? <Check className="h-3 w-3 text-accent" /> : <Copy className="h-3 w-3" />}
                  {copiedProxyConfig ? "Copied!" : "Copy Config"}
                </button>
              </div>
              <pre className="max-h-[340px] overflow-auto rounded-md border border-line bg-[#050507] p-3.5 font-mono text-[12px] leading-[1.6] text-muted">
                <code>{activeProxyText}</code>
              </pre>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        labelledBy="delete-project-title"
        className="max-w-[460px] overflow-hidden rounded-lg border border-red-500/25 bg-panel shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
      >
        <div className="space-y-4 p-5">
          <div className="flex items-start gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-danger/30 bg-danger/10 text-danger">
              <AlertTriangle className="h-4 w-4" />
            </span>
            <div>
              <h2 id="delete-project-title" className="text-[14px] font-medium text-fg">
                Delete project {project.name}
              </h2>
              <p className="mt-1 text-[11.5px] leading-5 text-muted">
                This permanently removes containers, Docker images, logs, and <code className="font-mono">.env</code> files. Type <code className="font-mono text-fg">{project.name}</code> to confirm.
              </p>
            </div>
          </div>

          <input
            value={deleteConfirmName}
            onChange={(e) => setDeleteConfirmName(e.target.value)}
            placeholder={project.name}
            autoFocus
            className="input-field font-mono text-[12px]"
          />

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setDeleteOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleDeleteProject()}
              disabled={deleting || deleteConfirmName.trim() !== project.name}
              className="btn-danger"
            >
              {deleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
              {deleting ? "Deleting…" : "Confirm Delete"}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

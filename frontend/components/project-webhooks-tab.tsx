"use client";

import { useEffect, useState } from "react";
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  Github,
  KeyRound,
  Loader2,
  RefreshCw,
  Webhook,
} from "lucide-react";
import { api, getApiBase } from "@/lib/api";
import type { Project } from "@/lib/types";
import NotificationWebhooksPanel from "./notification-webhooks-panel";
import { useToast } from "./toast-provider";

export default function ProjectWebhooksTab({
  project,
  onUpdated,
}: {
  project: Project;
  onUpdated: (project: Project) => void;
}) {
  const { pushToast } = useToast();

  const [autoDeploy, setAutoDeploy] = useState(project.autoDeploy ?? true);
  const [savingAutoDeploy, setSavingAutoDeploy] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const [copiedWebhookUrl, setCopiedWebhookUrl] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [rotatingSecret, setRotatingSecret] = useState(false);
  const [githubConnected, setGithubConnected] = useState(false);
  const [registeringWebhook, setRegisteringWebhook] = useState(false);
  const [portalBaseDomain, setPortalBaseDomain] = useState<string | null>(null);

  useEffect(() => {
    setAutoDeploy(project.autoDeploy ?? true);
  }, [project]);

  useEffect(() => {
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
  }, []);

  const webhookUrl = portalBaseDomain
    ? `https://${portalBaseDomain}/api/webhooks/github/${project.id}`
    : `${getApiBase()}/api/webhooks/github/${project.id}`;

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
        title: next ? "Auto-Deploy enabled" : "Auto-Deploy paused",
        message: next
          ? `Pushes to ${updated.branch} trigger automatic builds.`
          : "Incoming GitHub push events will be ignored.",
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

  const rotateSecret = async () => {
    if (rotatingSecret) return;
    setRotatingSecret(true);
    try {
      const res = await api.rotateWebhookSecret(project.id);
      if (res.project) onUpdated(res.project);
      pushToast({
        type: "success",
        title: "Webhook secret rotated",
        message: "Update the secret in GitHub Settings → Webhooks.",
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

  const registerGitHubWebhook = async () => {
    if (registeringWebhook) return;
    setRegisteringWebhook(true);
    try {
      const res = await api.registerProjectWebhook(project.id, { webhookUrl });
      pushToast({
        type: "success",
        title: "Webhook connected",
        message: `${res.updated ? "Updated" : "Registered"} webhook on GitHub for ${project.branch}.`,
      });
    } catch (err) {
      pushToast({
        type: "error",
        title: "Could not connect webhook",
        message: err instanceof Error ? err.message : "Unexpected error.",
      });
    } finally {
      setRegisteringWebhook(false);
    }
  };

  const copyWebhookUrl = () => {
    void navigator.clipboard.writeText(webhookUrl);
    setCopiedWebhookUrl(true);
    pushToast({ type: "success", title: "Copied", message: "Webhook URL copied." });
    window.setTimeout(() => setCopiedWebhookUrl(false), 1_600);
  };

  const copySecret = () => {
    if (!project.webhookSecret) return;
    void navigator.clipboard.writeText(project.webhookSecret);
    setCopiedSecret(true);
    pushToast({ type: "success", title: "Copied", message: "Webhook secret copied." });
    window.setTimeout(() => setCopiedSecret(false), 1_600);
  };

  return (
    <div className="space-y-6">
      <section className="panel overflow-hidden">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">GitHub Push-to-Deploy Webhook</h2>
            <p className="panel-caption mt-0.5">
              Verified with HMAC-SHA256 (<code className="font-mono">X-Hub-Signature-256</code>)
              on pushes to <code className="font-mono">{project.branch}</code>.
            </p>
          </div>
          <Webhook className="h-4 w-4 text-dim" strokeWidth={1.75} />
        </div>

        <div className="space-y-5 p-5">
          <div className="flex items-center justify-between gap-4 rounded-md border border-line bg-canvas px-4 py-3">
            <div>
              <p className="text-[13px] font-medium text-fg">Auto-Deploy on Push</p>
              <p className="mt-0.5 text-[11.5px] text-dim">
                Automatically rebuild and redeploy when commits reach{" "}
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
            <p className="field-label">Webhook Payload URL</p>
            <div className="flex items-center gap-2 rounded-md border border-line bg-raised pl-3 pr-1.5">
              <input
                readOnly
                value={webhookUrl}
                aria-label="Webhook URL"
                onClick={copyWebhookUrl}
                title="Click to copy Webhook URL"
                className="h-9 min-w-0 flex-1 cursor-pointer bg-transparent font-mono text-[12px] text-muted outline-none hover:text-fg"
              />
              <button
                type="button"
                onClick={copyWebhookUrl}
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
            <p className="field-hint">
              Paste this URL into your GitHub repository&apos;s Webhook settings (content type{" "}
              <code className="font-mono text-muted">application/json</code>).
            </p>
          </div>

          <div>
            <p className="field-label">Webhook Secret</p>
            <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-line bg-raised py-1 pl-3 pr-1.5">
              <code className="min-w-0 flex-1 truncate font-mono text-[12px] text-fg">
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
                aria-label={showSecret ? "Hide secret" : "Reveal secret"}
              >
                {showSecret ? (
                  <EyeOff className="h-3.5 w-3.5" strokeWidth={1.75} />
                ) : (
                  <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
                )}
              </button>
              <button
                type="button"
                disabled={!project.webhookSecret}
                onClick={copySecret}
                className="btn-secondary h-7 px-2.5 text-[11px]"
              >
                {copiedSecret ? (
                  <Check className="h-3.5 w-3.5 text-[#22c55e]" strokeWidth={1.75} />
                ) : (
                  <KeyRound className="h-3.5 w-3.5" strokeWidth={1.75} />
                )}
                {copiedSecret ? "Copied" : "Copy"}
              </button>
              <button
                type="button"
                onClick={() => void rotateSecret()}
                disabled={rotatingSecret}
                className="btn-ghost h-7 px-2.5 text-[11px]"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${rotatingSecret ? "animate-spin" : ""}`}
                  strokeWidth={1.75}
                />
                Rotate
              </button>
            </div>
            <p className="field-hint">
              GitHub signs every webhook payload with this secret. Rotate immediately if exposed.
            </p>
          </div>

          {githubConnected ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
              <div>
                <p className="text-[12.5px] font-medium text-fg">One-Click GitHub Registration</p>
                <p className="mt-0.5 text-[11.5px] text-dim">
                  Install or update this webhook automatically using your connected GitHub OAuth
                  account.
                </p>
              </div>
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
      </section>

      <NotificationWebhooksPanel
        projectId={project.id}
        title="Deployment Alert Webhooks"
        description={`Optional Discord, Slack, or HTTP JSON notifications scoped to ${project.name}.`}
      />
    </div>
  );
}

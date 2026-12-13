"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Bell, Loader2, Plus, Send, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import type { NotificationWebhook } from "@/lib/types";
import { useToast } from "./toast-provider";

export default function NotificationWebhooksPanel({
  projectId = null,
  title = "Notification Webhooks",
  description = "Send Discord, Slack, or custom JSON alerts on deployments and container stops.",
}: {
  projectId?: number | null;
  title?: string;
  description?: string;
}) {
  const { pushToast } = useToast();
  const [webhooks, setWebhooks] = useState<NotificationWebhook[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [provider, setProvider] = useState<"discord" | "slack" | "custom">("discord");
  const [url, setUrl] = useState("");
  const [onSuccess, setOnSuccess] = useState(true);
  const [onFailure, setOnFailure] = useState(true);
  const [onContainerStop, setOnContainerStop] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [testingId, setTestingId] = useState<number | null>(null);
  const [togglingId, setTogglingId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const items = await api.getNotificationWebhooks(projectId === null ? "global" : projectId);
      setWebhooks(items);
    } catch (error) {
      pushToast({
        type: "error",
        title: "Could not load webhooks",
        message: error instanceof Error ? error.message : "Unexpected error.",
      });
    } finally {
      setLoading(false);
    }
  }, [projectId, pushToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (!url.trim()) return;
    setSubmitting(true);
    try {
      const created = await api.createNotificationWebhook({
        projectId,
        name: name.trim() || undefined,
        provider,
        url: url.trim(),
        onSuccess,
        onFailure,
        onContainerStop,
        enabled: true,
      });
      setWebhooks((current) => [created, ...current]);
      setName("");
      setUrl("");
      pushToast({
        type: "success",
        title: "Webhook added",
        message: `${created.name} is active.`,
      });
    } catch (error) {
      pushToast({
        type: "error",
        title: "Could not add webhook",
        message: error instanceof Error ? error.message : "Invalid webhook configuration.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const toggleFlag = async (
    webhook: NotificationWebhook,
    field: "enabled" | "onSuccess" | "onFailure" | "onContainerStop",
  ) => {
    setTogglingId(webhook.id);
    try {
      const updated = await api.updateNotificationWebhook(webhook.id, {
        [field]: !webhook[field],
      });
      setWebhooks((current) => current.map((item) => (item.id === webhook.id ? updated : item)));
    } catch (error) {
      pushToast({
        type: "error",
        title: "Update failed",
        message: error instanceof Error ? error.message : "Could not update webhook.",
      });
    } finally {
      setTogglingId(null);
    }
  };

  const sendTest = async (webhook: NotificationWebhook) => {
    setTestingId(webhook.id);
    try {
      const res = await api.testNotificationWebhook(webhook.id);
      pushToast({
        type: "success",
        title: "Test notification sent",
        message: `${webhook.name} responded with HTTP ${res.statusCode || 200}.`,
      });
    } catch (error) {
      pushToast({
        type: "error",
        title: "Test notification failed",
        message: error instanceof Error ? error.message : "Could not deliver webhook.",
      });
    } finally {
      setTestingId(null);
    }
  };

  const remove = async (webhook: NotificationWebhook) => {
    setDeletingId(webhook.id);
    try {
      await api.deleteNotificationWebhook(webhook.id);
      setWebhooks((current) => current.filter((item) => item.id !== webhook.id));
      pushToast({
        type: "info",
        title: "Webhook removed",
        message: webhook.name,
      });
    } catch (error) {
      pushToast({
        type: "error",
        title: "Could not delete webhook",
        message: error instanceof Error ? error.message : "Unexpected error.",
      });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section className="panel overflow-hidden">
      <div className="panel-header">
        <div>
          <h2 className="panel-title">{title}</h2>
          <p className="panel-caption mt-0.5">{description}</p>
        </div>
        <Bell className="h-4 w-4 text-dim" strokeWidth={1.8} />
      </div>

      <div className="space-y-4 p-4">
        <form onSubmit={(e) => void create(e)} className="space-y-3 rounded-md border border-line bg-[#0a0b0d] p-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[140px_180px_minmax(0,1fr)]">
            <div>
              <label className="field-label">Provider</label>
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value as "discord" | "slack" | "custom")}
                className="input-field h-8 text-[11.5px]"
              >
                <option value="discord">Discord</option>
                <option value="slack">Slack</option>
                <option value="custom">Custom JSON</option>
              </select>
            </div>
            <div>
              <label className="field-label">Label</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Production Alerts"
                className="input-field h-8 text-[11.5px]"
              />
            </div>
            <div>
              <label className="field-label">Webhook URL</label>
              <input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://discord.com/api/webhooks/..."
                required
                className="input-field h-8 font-mono text-[11.5px]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-4 text-[11px] text-muted">
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={onSuccess}
                  onChange={(e) => setOnSuccess(e.target.checked)}
                  className="accent-accent"
                />
                Deployment Succeeded
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={onFailure}
                  onChange={(e) => setOnFailure(e.target.checked)}
                  className="accent-accent"
                />
                Deployment Failed
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={onContainerStop}
                  onChange={(e) => setOnContainerStop(e.target.checked)}
                  className="accent-accent"
                />
                Container Stopped / Crashed
              </label>
            </div>

            <button type="submit" disabled={submitting || !url.trim()} className="btn-primary h-7 px-3 text-[11px]">
              {submitting ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />}
              Add webhook
            </button>
          </div>
        </form>

        {loading ? (
          <div className="space-y-2">
            <div className="skeleton h-12 w-full" />
            <div className="skeleton h-12 w-full" />
          </div>
        ) : webhooks.length === 0 ? (
          <p className="rounded-md border border-dashed border-line bg-[#0a0b0d] px-3 py-4 text-center text-[11px] text-dim">
            No notification webhooks configured yet.
          </p>
        ) : (
          <div className="divide-y divide-line rounded-md border border-line bg-[#0a0b0d]">
            {webhooks.map((webhook) => (
              <div key={webhook.id} className="space-y-2.5 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[12px] font-medium text-fg">{webhook.name}</span>
                      <span className="rounded border border-line bg-raised px-1.5 py-0.5 font-mono text-[9.5px] uppercase text-muted">
                        {webhook.provider}
                      </span>
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[9.5px] font-medium ${
                          webhook.enabled
                            ? "border-accent/20 bg-accent/[0.08] text-accent"
                            : "border-line bg-white/[0.03] text-dim"
                        }`}
                      >
                        {webhook.enabled ? "Enabled" : "Paused"}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate font-mono text-[10px] text-dim" title={webhook.url}>
                      {webhook.url}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void sendTest(webhook)}
                      disabled={testingId === webhook.id}
                      className="btn-secondary h-7 px-2.5 text-[10.5px]"
                    >
                      {testingId === webhook.id ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Send className="h-3 w-3" />
                      )}
                      Send Test Notification
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleFlag(webhook, "enabled")}
                      disabled={togglingId === webhook.id}
                      className="btn-ghost h-7 px-2 text-[10.5px]"
                    >
                      {webhook.enabled ? "Disable" : "Enable"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void remove(webhook)}
                      disabled={deletingId === webhook.id}
                      className="icon-btn h-7 w-7 hover:border-danger/30 hover:text-danger"
                      aria-label={`Delete ${webhook.name}`}
                    >
                      {deletingId === webhook.id ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Trash2 className="h-3 w-3" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-[10.5px] text-muted">
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={webhook.onSuccess}
                      disabled={togglingId === webhook.id}
                      onChange={() => void toggleFlag(webhook, "onSuccess")}
                      className="accent-accent"
                    />
                    Deployment Succeeded
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={webhook.onFailure}
                      disabled={togglingId === webhook.id}
                      onChange={() => void toggleFlag(webhook, "onFailure")}
                      className="accent-accent"
                    />
                    Deployment Failed
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={webhook.onContainerStop}
                      disabled={togglingId === webhook.id}
                      onChange={() => void toggleFlag(webhook, "onContainerStop")}
                      className="accent-accent"
                    />
                    Container Stopped / Crashed
                  </label>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

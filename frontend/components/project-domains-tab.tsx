"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  Copy,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import type { DomainVerifyResponse, Project, ProjectDomain } from "@/lib/types";
import { Modal } from "./modal";
import { useToast } from "./toast-provider";

export default function ProjectDomainsTab({
  project,
  onUpdated,
}: {
  project: Project;
  onUpdated: (project: Project) => void;
}) {
  const { pushToast } = useToast();

  const [customDomain, setCustomDomain] = useState(project.customDomain || "");
  const [savingDomain, setSavingDomain] = useState(false);
  const [domainError, setDomainError] = useState<string | null>(null);
  const [portalBaseDomain, setPortalBaseDomain] = useState<string | null>(null);
  const [copiedDefault, setCopiedDefault] = useState(false);

  const [domains, setDomains] = useState<ProjectDomain[]>([]);
  const [domainsLoading, setDomainsLoading] = useState(true);
  const [newDomain, setNewDomain] = useState("");
  const [addingDomain, setAddingDomain] = useState(false);
  const [verifyingDomainId, setVerifyingDomainId] = useState<number | null>(null);
  const [verifyResults, setVerifyResults] = useState<Record<number, DomainVerifyResponse>>({});
  const [proxyDomain, setProxyDomain] = useState<ProjectDomain | null>(null);
  const [proxyMode, setProxyMode] = useState<"nginx" | "caddy">("caddy");
  const [copiedProxyConfig, setCopiedProxyConfig] = useState(false);

  useEffect(() => {
    setCustomDomain(project.customDomain || "");
    setDomainError(null);
  }, [project]);

  const loadDomains = useCallback(async () => {
    setDomainsLoading(true);
    try {
      const list = await api.getProjectDomains(project.id);
      setDomains(list);
    } catch {
      // Non-fatal if list is empty.
    } finally {
      setDomainsLoading(false);
    }
  }, [project.id]);

  useEffect(() => {
    void loadDomains();
    api
      .getSettings()
      .then((s) => {
        if (s.config.baseDomain) setPortalBaseDomain(s.config.baseDomain);
      })
      .catch(() => undefined);
  }, [loadDomains]);

  const defaultSubdomainUrl = portalBaseDomain
    ? `https://${project.slug}.${portalBaseDomain}`
    : !project.customDomain && project.publicUrl
      ? project.publicUrl
      : `https://${project.slug}.sslip.io`;

  const savePrimaryDomain = async (event: FormEvent) => {
    event.preventDefault();
    if (savingDomain) return;
    setSavingDomain(true);
    setDomainError(null);
    try {
      const res = await api.updateProjectDomain(project.id, customDomain.trim() || null);
      onUpdated(res.project);
      pushToast({
        type: "success",
        title: res.project.customDomain ? "Domain saved" : "Custom domain cleared",
        message: res.project.customDomain
          ? `https://${res.project.customDomain} synced live in Caddy.`
          : `Primary URL reverted to ${defaultSubdomainUrl}.`,
      });
    } catch (err) {
      setDomainError(err instanceof Error ? err.message : "Could not save custom domain.");
    } finally {
      setSavingDomain(false);
    }
  };

  const addDomain = async (event: FormEvent) => {
    event.preventDefault();
    if (!newDomain.trim() || addingDomain) return;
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
        message: err instanceof Error ? err.message : "Invalid hostname.",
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
      <section className="panel overflow-hidden">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Default Subdomain</h2>
            <p className="panel-caption mt-0.5">
              Automatically provisioned HTTPS URL assigned to this project on DeployeDeck.
            </p>
          </div>
          <Globe className="h-4 w-4 text-dim" strokeWidth={1.75} />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 p-5">
          <a
            href={defaultSubdomainUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-w-0 items-center gap-1.5 font-mono text-[13px] text-fg transition-colors duration-150 hover:text-muted"
          >
            <span className="truncate">{defaultSubdomainUrl}</span>
            <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-dim" strokeWidth={1.75} />
          </a>

          <button
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(defaultSubdomainUrl);
              setCopiedDefault(true);
              pushToast({ type: "success", title: "Copied", message: defaultSubdomainUrl });
              window.setTimeout(() => setCopiedDefault(false), 1_600);
            }}
            className="btn-secondary h-8 px-3 text-[12px]"
          >
            {copiedDefault ? (
              <Check className="h-3.5 w-3.5 text-[#22c55e]" strokeWidth={1.75} />
            ) : (
              <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
            )}
            {copiedDefault ? "Copied" : "Copy URL"}
          </button>
        </div>
      </section>

      <section className="panel overflow-hidden">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Custom Domain</h2>
            <p className="panel-caption mt-0.5">
              Connect your own domain (synced live via Caddy without requiring a rebuild).
            </p>
          </div>
        </div>

        <form onSubmit={(e) => void savePrimaryDomain(e)} className="space-y-4 p-5">
          {domainError ? (
            <div className="flex items-start gap-2 rounded-md border border-danger/25 bg-danger/[0.06] px-3 py-2">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger" strokeWidth={1.75} />
              <p className="text-[11.5px] text-danger/90">{domainError}</p>
            </div>
          ) : null}

          <div>
            <label htmlFor="workspace-custom-domain" className="field-label">
              Primary Custom Domain
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                id="workspace-custom-domain"
                value={customDomain}
                onChange={(e) => {
                  setDomainError(null);
                  setCustomDomain(e.target.value);
                }}
                placeholder="e.g. aruu.duckdns.org"
                disabled={savingDomain}
                className="input-field flex-1 font-mono text-[12.5px]"
                autoComplete="off"
                spellCheck={false}
              />
              <button
                type="submit"
                disabled={savingDomain}
                className="btn-primary h-9 shrink-0 px-4"
              >
                {savingDomain ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                ) : (
                  <Save className="h-3.5 w-3.5" strokeWidth={1.75} />
                )}
                {savingDomain ? "Saving…" : "Save Domain"}
              </button>
            </div>
            <p className="field-hint">
              Point an A or CNAME record to this server&apos;s IP before saving. Leave blank and save
              to remove the custom domain.
            </p>
          </div>
        </form>
      </section>

      <section className="panel overflow-hidden">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Additional Domains &amp; Reverse Proxy Config</h2>
            <p className="panel-caption mt-0.5">
              Attach extra hostnames, verify DNS A-records, or export Nginx/Caddy configs.
            </p>
          </div>
        </div>

        <div className="space-y-4 p-5">
          <form onSubmit={(e) => void addDomain(e)} className="flex flex-col gap-2 sm:flex-row">
            <input
              value={newDomain}
              onChange={(e) => setNewDomain(e.target.value)}
              placeholder="e.g. api.yourdomain.com"
              className="input-field h-9 flex-1 font-mono text-[12px]"
              autoComplete="off"
              spellCheck={false}
            />
            <button
              type="submit"
              disabled={addingDomain || !newDomain.trim()}
              className="btn-secondary h-9 shrink-0 px-3.5 text-[12px]"
            >
              {addingDomain ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
              ) : (
                <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
              Attach Domain
            </button>
          </form>

          {domainsLoading ? (
            <div className="skeleton h-12 w-full" />
          ) : domains.length === 0 ? (
            <p className="rounded-md border border-dashed border-line bg-canvas px-4 py-4 text-[12px] text-dim">
              No additional hostnames attached yet.
            </p>
          ) : (
            <div className="divide-y divide-line rounded-md border border-line bg-canvas">
              {domains.map((dom) => {
                const verify = verifyResults[dom.id];
                return (
                  <div key={dom.id} className="space-y-2 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[12.5px] font-medium text-fg">
                          {dom.domain}
                        </span>
                        {dom.sslEnabled ? (
                          <span className="inline-flex items-center gap-1 rounded border border-[#22c55e]/25 bg-[#22c55e]/10 px-1.5 py-0.5 text-[10px] text-[#22c55e]">
                            <ShieldCheck className="h-3 w-3" strokeWidth={1.75} />
                            HTTPS
                          </span>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void verifyDomain(dom)}
                          disabled={verifyingDomainId === dom.id}
                          className="btn-secondary h-7 px-2.5 text-[11px]"
                        >
                          {verifyingDomainId === dom.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" strokeWidth={1.75} />
                          ) : (
                            <RefreshCw className="h-3 w-3" strokeWidth={1.75} />
                          )}
                          Verify DNS
                        </button>
                        <button
                          type="button"
                          onClick={() => setProxyDomain(dom)}
                          className="btn-secondary h-7 px-2.5 text-[11px]"
                        >
                          Proxy Config
                        </button>
                        <button
                          type="button"
                          onClick={() => void removeDomain(dom)}
                          className="icon-btn h-7 w-7 hover:border-danger/30 hover:text-danger"
                          aria-label={`Remove ${dom.domain}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                      </div>
                    </div>

                    {verify ? (
                      <div
                        className={`rounded border px-2.5 py-1.5 font-mono text-[11px] ${
                          verify.matchesServer
                            ? "border-[#22c55e]/25 bg-[#22c55e]/10 text-[#22c55e]"
                            : "border-[#eab308]/25 bg-[#eab308]/10 text-[#eab308]"
                        }`}
                      >
                        {verify.error
                          ? `DNS lookup failed: ${verify.error}`
                          : verify.matchesServer
                            ? `Verified: resolves to ${verify.resolvedIps.join(", ")} (matches ${verify.serverPublicIp}).`
                            : `Pending: resolves to ${verify.resolvedIps.join(", ") || "none"} (expected ${verify.serverPublicIp || "server IP"}).`}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <Modal
        open={proxyDomain !== null}
        onClose={() => setProxyDomain(null)}
        labelledBy="domains-proxy-config-title"
        className="max-w-[640px] overflow-hidden rounded-lg border border-line bg-panel shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
      >
        {proxyDomain ? (
          <div>
            <div className="flex items-start justify-between gap-3 border-b border-line bg-chrome px-5 py-4">
              <div>
                <h3 id="domains-proxy-config-title" className="text-[14px] font-semibold text-fg">
                  Reverse Proxy Config — {proxyDomain.domain}
                </h3>
                <p className="mt-0.5 text-[11.5px] text-dim">
                  Routes incoming HTTP/HTTPS traffic to{" "}
                  <code className="font-mono text-fg">127.0.0.1:{activeHostPort}</code>.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setProxyDomain(null)}
                className="icon-btn h-7 w-7"
                aria-label="Close"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </div>

            <div className="space-y-3 p-5">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex rounded-md border border-line bg-[#050507] p-0.5">
                  {(["caddy", "nginx"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setProxyMode(mode)}
                      className={`h-7 rounded px-3 text-[11px] font-medium transition-colors duration-150 ${
                        proxyMode === mode ? "bg-raised text-fg" : "text-muted hover:text-fg"
                      }`}
                    >
                      {mode === "caddy" ? "Caddy (Auto HTTPS)" : "Nginx + Certbot"}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(activeProxyText);
                    setCopiedProxyConfig(true);
                    pushToast({ type: "success", title: "Copied", message: "Proxy config copied." });
                    window.setTimeout(() => setCopiedProxyConfig(false), 1_600);
                  }}
                  className="btn-secondary h-7 px-2.5 text-[11px]"
                >
                  {copiedProxyConfig ? (
                    <Check className="h-3 w-3 text-[#22c55e]" strokeWidth={1.75} />
                  ) : (
                    <Copy className="h-3 w-3" strokeWidth={1.75} />
                  )}
                  {copiedProxyConfig ? "Copied" : "Copy Config"}
                </button>
              </div>

              <pre className="max-h-[340px] overflow-auto rounded-md border border-line bg-[#050507] p-4 font-mono text-[12px] leading-[1.6] text-muted">
                <code>{activeProxyText}</code>
              </pre>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

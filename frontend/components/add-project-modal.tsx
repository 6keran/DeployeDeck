"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  AlertCircle,
  ArrowDownToLine,
  ChevronDown,
  Github,
  GitBranch,
  Globe,
  Link2,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  Rocket,
  Search,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import type {
  CreateProjectPayload,
  Deployment,
  GitHubConnectionStatus,
  GitHubRepoItem,
  Project,
} from "@/lib/types";
import EnvVarsEditor, {
  type EnvVarDraft,
  toEnvVarPayloads,
  validateEnvVarDrafts,
} from "./env-vars-editor";
import { Modal } from "./modal";
import { useToast } from "./toast-provider";

function deriveName(repoUrl: string): string {
  const match = repoUrl.trim().match(/^https?:\/\/github\.com\/[^/]+\/([^/?#]+?)(?:\.git)?\/?$/i);
  return match ? match[1] : "";
}

export default function AddProjectModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (project: Project, initialDeployment?: Deployment | null) => void;
}) {
  const [tab, setTab] = useState<"manual" | "github">("manual");
  const [name, setName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [repoUrl, setRepoUrl] = useState("");
  const [optionalOpen, setOptionalOpen] = useState(false);
  const [customDomain, setCustomDomain] = useState("");
  const [branch, setBranch] = useState("main");
  const [envRows, setEnvRows] = useState<EnvVarDraft[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [ghStatus, setGhStatus] = useState<GitHubConnectionStatus | null>(null);
  const [ghStatusLoading, setGhStatusLoading] = useState(false);
  const [repos, setRepos] = useState<GitHubRepoItem[]>([]);
  const [reposLoading, setReposLoading] = useState(false);
  const [repoSearch, setRepoSearch] = useState("");
  const [disconnecting, setDisconnecting] = useState(false);
  const [importingRepoId, setImportingRepoId] = useState<number | null>(null);

  const { pushToast } = useToast();

  const loadGitHubAccount = useCallback(async () => {
    setGhStatusLoading(true);
    try {
      const status = await api.getGitHubStatus();
      setGhStatus(status);
      if (status.connected) {
        setReposLoading(true);
        try {
          const list = await api.getGitHubRepos();
          setRepos(list);
        } catch (repoErr) {
          setError(repoErr instanceof Error ? repoErr.message : "Could not load repositories.");
        } finally {
          setReposLoading(false);
        }
      } else {
        setRepos([]);
      }
    } catch {
      // Non-fatal on manual tab.
    } finally {
      setGhStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setTab("manual");
    setName("");
    setNameTouched(false);
    setRepoUrl("");
    setOptionalOpen(false);
    setCustomDomain("");
    setBranch("main");
    setEnvRows([]);
    setRepoSearch("");
    setError(null);
    setSubmitting(false);
    setImportingRepoId(null);
    void loadGitHubAccount();
  }, [open, loadGitHubAccount]);

  const filteredRepos = useMemo(() => {
    const q = repoSearch.trim().toLowerCase();
    if (!q) return repos;
    return repos.filter(
      (r) => r.full_name.toLowerCase().includes(q) || r.name.toLowerCase().includes(q),
    );
  }, [repos, repoSearch]);

  const handleDisconnect = async () => {
    if (disconnecting) return;
    setDisconnecting(true);
    setError(null);
    try {
      await api.disconnectGitHub();
      setGhStatus((prev) => ({
        connected: false,
        oauthConfigured: prev?.oauthConfigured,
      }));
      setRepos([]);
      pushToast({
        type: "info",
        title: "GitHub disconnected",
        message: "Removed the stored GitHub OAuth connection.",
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not disconnect GitHub.");
    } finally {
      setDisconnecting(false);
    }
  };

  const handleImportRepo = async (repo: GitHubRepoItem) => {
    if (importingRepoId !== null) return;
    setError(null);
    setImportingRepoId(repo.id);
    try {
      const project = await api.createProject({
        name: repo.name.slice(0, 60),
        repoUrl: repo.html_url,
        branch: repo.default_branch || "main",
        testCommand: "",
        dockerImage: "",
        containerPort: 3000,
      });
      let deployment: Deployment | null = null;
      try {
        const depRes = await api.deployProject(project.id);
        deployment = depRes.deployment;
      } catch {
        // Project still created cleanly even if immediate deploy fails to queue.
      }
      onCreated(project, deployment);
      pushToast({
        type: "success",
        title: deployment ? "Project created & deploying" : "Repository imported",
        message: deployment
          ? `${project.name} deployment #${deployment.id} started.`
          : `${project.name} is ready to deploy.`,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not import repository.");
    } finally {
      setImportingRepoId(null);
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    if (name.trim().length < 2) {
      setError("Project name must be at least 2 characters.");
      return;
    }
    if (!/^https?:\/\/github\.com\/[^/]+\/[^/]+\/?$/i.test(repoUrl.trim())) {
      setError("Enter a valid GitHub repository URL, e.g. https://github.com/username/repo.");
      return;
    }

    const envError = validateEnvVarDrafts(envRows);
    if (envError) {
      setError(envError);
      return;
    }

    const envVars = toEnvVarPayloads(envRows);
    const payload: CreateProjectPayload = {
      name: name.trim(),
      repoUrl: repoUrl.trim(),
      branch: branch.trim() || "main",
      testCommand: "",
      dockerImage: "",
      containerPort: 3000,
      ...(customDomain.trim() ? { customDomain: customDomain.trim() } : {}),
      ...(envVars.length > 0 ? { envVars } : {}),
    };

    setSubmitting(true);
    try {
      const project = await api.createProject(payload);
      let initialDeployment: Deployment | null = null;
      try {
        const depRes = await api.deployProject(project.id);
        initialDeployment = depRes.deployment;
      } catch (deployErr) {
        pushToast({
          type: "error",
          title: "Project created, deploy could not start",
          message: deployErr instanceof Error ? deployErr.message : "Unexpected error.",
        });
      }

      onCreated(project, initialDeployment);
      if (initialDeployment) {
        pushToast({
          type: "success",
          title: "Project created & deploying",
          message: `${project.name} deployment #${initialDeployment.id} started.`,
        });
      }
      onClose();
    } catch (submitError) {
      setError(
        submitError instanceof Error ? submitError.message : "Could not create project.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      labelledBy="add-project-title"
      className="max-w-[560px] overflow-hidden rounded-xl border border-line bg-[#0c0d10] shadow-[0_30px_100px_rgba(0,0,0,0.75)]"
    >
      <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
        <div>
          <h2 id="add-project-title" className="text-[15px] font-medium text-fg">
            New Project
          </h2>
          <p className="mt-0.5 text-[12px] text-dim">
            Deploy any GitHub repository with automatic stack detection.
          </p>
        </div>
        <button type="button" onClick={onClose} className="icon-btn h-7 w-7" aria-label="Close">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex items-center gap-1 border-b border-line bg-white/[0.012] px-6 py-2">
        <button
          type="button"
          onClick={() => {
            setError(null);
            setTab("manual");
          }}
          className={`inline-flex h-7 items-center gap-1.5 rounded-md px-3 text-[11.5px] font-medium transition ${
            tab === "manual"
              ? "border border-line-strong bg-raised text-fg"
              : "border border-transparent text-muted hover:text-fg"
          }`}
        >
          <Link2 className="h-3.5 w-3.5" />
          GitHub Repo Link
        </button>
        <button
          type="button"
          onClick={() => {
            setError(null);
            setTab("github");
          }}
          className={`inline-flex h-7 items-center gap-1.5 rounded-md px-3 text-[11.5px] font-medium transition ${
            tab === "github"
              ? "border border-line-strong bg-raised text-fg"
              : "border border-transparent text-muted hover:text-fg"
          }`}
        >
          <Github className="h-3.5 w-3.5" />
          GitHub Account
        </button>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 border-b border-danger/20 bg-danger/[0.06] px-6 py-2.5"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger" />
          <p className="text-[11.5px] leading-5 text-danger/90">{error}</p>
        </div>
      ) : null}

      {tab === "github" ? (
        <div className="max-h-[70vh] space-y-4 overflow-y-auto px-6 py-5">
          {ghStatusLoading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-[12px] text-muted">
              <Loader2 className="h-4 w-4 animate-spin text-accent" />
              Checking GitHub connection…
            </div>
          ) : !ghStatus?.connected ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-line bg-[#08090c] px-6 py-10 text-center">
              <span className="grid h-11 w-11 place-items-center rounded-xl border border-line bg-panel text-fg">
                <Github className="h-5 w-5" />
              </span>
              <h3 className="mt-3.5 text-[13.5px] font-medium text-fg">
                Connect your GitHub Account
              </h3>
              <p className="mt-1.5 max-w-sm text-[11.5px] leading-5 text-dim">
                Authorize DeployeDeck via GitHub OAuth to import and deploy both public and private
                repositories with one click.
              </p>

              <a
                href={api.getGitHubConnectUrl()}
                className="btn-primary mt-5 h-9 px-4 text-[12px]"
              >
                <Github className="h-3.5 w-3.5" />
                Connect GitHub Account
              </a>

              {ghStatus && ghStatus.oauthConfigured === false ? (
                <p className="mt-3 max-w-sm rounded border border-warn/25 bg-warn/[0.06] px-3 py-1.5 text-[10.5px] text-warn">
                  Set <code className="font-mono">GITHUB_CLIENT_ID</code> and{" "}
                  <code className="font-mono">GITHUB_CLIENT_SECRET</code> in backend{" "}
                  <code className="font-mono">.env</code> to enable GitHub OAuth.
                </p>
              ) : null}
            </div>
          ) : (
            <div className="space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-panel/70 px-3.5 py-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  {ghStatus.avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={ghStatus.avatarUrl}
                      alt={ghStatus.username || "GitHub"}
                      className="h-7 w-7 rounded-full border border-line"
                    />
                  ) : (
                    <span className="grid h-7 w-7 place-items-center rounded-full border border-line bg-raised">
                      <Github className="h-3.5 w-3.5 text-fg" />
                    </span>
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                      <span className="truncate font-mono text-[12px] font-medium text-fg">
                        @{ghStatus.username}
                      </span>
                    </div>
                    <p className="text-[10px] text-dim">Public &amp; private access active</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void loadGitHubAccount()}
                    disabled={reposLoading}
                    className="icon-btn h-7 w-7"
                    title="Refresh repositories"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${reposLoading ? "animate-spin" : ""}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDisconnect()}
                    disabled={disconnecting}
                    className="btn-secondary h-7 px-2.5 text-[11px] hover:border-danger/30 hover:text-danger"
                  >
                    {disconnecting ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <LogOut className="h-3 w-3" />
                    )}
                    Disconnect
                  </button>
                </div>
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-dim" />
                <input
                  value={repoSearch}
                  onChange={(e) => setRepoSearch(e.target.value)}
                  placeholder="Search repositories..."
                  className="input-field pl-9 font-mono text-[12px]"
                  autoComplete="off"
                  spellCheck={false}
                />
              </div>

              {reposLoading ? (
                <div className="flex items-center justify-center gap-2 py-10 text-[11.5px] text-muted">
                  <Loader2 className="h-4 w-4 animate-spin text-accent" />
                  Loading repositories…
                </div>
              ) : filteredRepos.length === 0 ? (
                <div className="rounded-lg border border-line bg-[#08090c] px-4 py-8 text-center text-[11.5px] text-dim">
                  {repos.length === 0
                    ? "No repositories found on this GitHub account."
                    : `No repositories match "${repoSearch}".`}
                </div>
              ) : (
                <div className="max-h-[320px] divide-y divide-line overflow-y-auto rounded-lg border border-line bg-[#08090c]">
                  {filteredRepos.map((repo) => {
                    const importing = importingRepoId === repo.id;
                    return (
                      <div
                        key={repo.id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 transition hover:bg-white/[0.02]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate font-mono text-[12px] font-medium text-fg">
                              {repo.full_name}
                            </span>
                            {repo.private ? (
                              <span className="inline-flex items-center gap-1 rounded border border-warn/30 bg-warn/[0.08] px-1.5 py-0.5 text-[9.5px] font-medium text-warn">
                                <Lock className="h-2.5 w-2.5" />
                                Private
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded border border-line bg-panel px-1.5 py-0.5 text-[9.5px] text-dim">
                                <Globe className="h-2.5 w-2.5" />
                                Public
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex items-center gap-2 font-mono text-[10px] text-dim">
                            <span className="inline-flex items-center gap-1">
                              <GitBranch className="h-2.5 w-2.5" />
                              {repo.default_branch}
                            </span>
                            <span>·</span>
                            <span>updated {timeAgo(repo.updated_at)}</span>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={importingRepoId !== null}
                          onClick={() => void handleImportRepo(repo)}
                          className="btn-primary h-7 shrink-0 px-2.5 text-[11px]"
                        >
                          {importing ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <ArrowDownToLine className="h-3 w-3" />
                          )}
                          {importing ? "Deploying…" : "Import & Deploy"}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <form onSubmit={submit}>
          <div className="max-h-[68vh] space-y-5 overflow-y-auto px-6 py-5">
            <div>
              <label htmlFor="project-name" className="field-label">
                Project Name
              </label>
              <input
                id="project-name"
                value={name}
                onChange={(event) => {
                  setNameTouched(true);
                  setError(null);
                  setName(event.target.value);
                }}
                className="input-field text-[13px]"
                placeholder="e.g. flowers"
                autoFocus
                autoComplete="off"
                maxLength={60}
              />
              <p className="field-hint">
                Shown on your dashboard card and used to build your default subdomain URL.
              </p>
            </div>

            <div>
              <label htmlFor="repo-url" className="field-label">
                GitHub Repository URL
              </label>
              <input
                id="repo-url"
                value={repoUrl}
                onChange={(event) => {
                  setError(null);
                  const value = event.target.value;
                  setRepoUrl(value);
                  if (!nameTouched) setName(deriveName(value));
                }}
                className="input-field font-mono text-[12.5px]"
                placeholder="https://github.com/username/repo"
                autoComplete="off"
                spellCheck={false}
              />
              <p className="field-hint">
                {ghStatus?.connected
                  ? `Supports public repos and private repos via connected account (@${ghStatus.username}).`
                  : "Public repository URL. For private repos, connect your account in the GitHub Account tab."}
              </p>
            </div>

            <div className="rounded-lg border border-line bg-[#08090c]">
              <button
                type="button"
                onClick={() => setOptionalOpen((cur) => !cur)}
                aria-expanded={optionalOpen}
                className="flex w-full items-center justify-between px-4 py-3 text-left text-[12px] font-medium text-fg transition hover:bg-white/[0.02]"
              >
                <span>Optional Settings (Domain, Branch, Env)</span>
                <ChevronDown
                  className={`h-4 w-4 text-dim transition-transform duration-150 ${
                    optionalOpen ? "rotate-180" : ""
                  }`}
                />
              </button>

              {optionalOpen ? (
                <div className="space-y-4 border-t border-line px-4 py-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="custom-domain" className="field-label">
                        Custom Domain
                      </label>
                      <input
                        id="custom-domain"
                        value={customDomain}
                        onChange={(event) => {
                          setError(null);
                          setCustomDomain(event.target.value);
                        }}
                        className="input-field font-mono text-[12px]"
                        placeholder="e.g. aruu.duckdns.org"
                        autoComplete="off"
                        spellCheck={false}
                      />
                      <p className="field-hint">
                        Optional domain served via Caddy with HTTPS.
                      </p>
                    </div>

                    <div>
                      <label htmlFor="branch" className="field-label">
                        Branch
                      </label>
                      <input
                        id="branch"
                        value={branch}
                        onChange={(event) => {
                          setError(null);
                          setBranch(event.target.value);
                        }}
                        className="input-field font-mono text-[12px]"
                        placeholder="main"
                        autoComplete="off"
                        spellCheck={false}
                      />
                      <p className="field-hint">
                        Defaults to <code className="font-mono text-muted">main</code> (falls back to
                        repo default).
                      </p>
                    </div>
                  </div>

                  <div>
                    <EnvVarsEditor
                      rows={envRows}
                      onChange={(next) => {
                        setError(null);
                        setEnvRows(next);
                      }}
                      disabled={submitting}
                      compact
                    />
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-line bg-white/[0.012] px-6 py-3.5">
            <button type="button" onClick={onClose} className="btn-secondary h-9 px-4">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="btn-primary h-9 px-4">
              {submitting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Rocket className="h-3.5 w-3.5" />
              )}
              {submitting ? "Creating & Deploying…" : "Create & Deploy"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

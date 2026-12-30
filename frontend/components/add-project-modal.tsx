"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  GitBranch,
  Github,
  Globe,
  Loader2,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Rocket,
  Search,
  TestTube2,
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
import DockerfileTemplatePicker from "./dockerfile-template-picker";
import EnvVarsEditor, {
  type EnvVarDraft,
  toEnvVarPayloads,
  validateEnvVarDrafts,
} from "./env-vars-editor";
import { Modal } from "./modal";
import { useToast } from "./toast-provider";

const EMPTY_FORM = {
  name: "",
  repoUrl: "",
  branch: "main",
  customDomain: "",
  testCommand: "",
  dockerImage: "",
  containerPort: "3000",
};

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
  onCreated: (project: Project, deployment?: Deployment | null) => void;
}) {
  const { pushToast } = useToast();
  const [form, setForm] = useState(EMPTY_FORM);
  const [nameTouched, setNameTouched] = useState(false);
  const [optionalOpen, setOptionalOpen] = useState(false);
  const [customDockerfile, setCustomDockerfile] = useState("");
  const [envRows, setEnvRows] = useState<EnvVarDraft[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [githubPickerOpen, setGithubPickerOpen] = useState(false);
  const [ghStatus, setGhStatus] = useState<GitHubConnectionStatus | null>(null);
  const [ghStatusLoading, setGhStatusLoading] = useState(false);
  const [repos, setRepos] = useState<GitHubRepoItem[]>([]);
  const [reposLoading, setReposLoading] = useState(false);
  const [repoSearch, setRepoSearch] = useState("");
  const [disconnecting, setDisconnecting] = useState(false);
  const [selectedRepoId, setSelectedRepoId] = useState<number | null>(null);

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
      // Non-fatal: users can still paste any GitHub URL manually.
    } finally {
      setGhStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setForm(EMPTY_FORM);
    setNameTouched(false);
    setOptionalOpen(false);
    setCustomDockerfile("");
    setEnvRows([]);
    setRepoSearch("");
    setError(null);
    setSubmitting(false);
    setSelectedRepoId(null);
    setGithubPickerOpen(false);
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
        message: "Removed stored GitHub OAuth credentials.",
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not disconnect GitHub.");
    } finally {
      setDisconnecting(false);
    }
  };

  const selectGitHubRepo = (repo: GitHubRepoItem) => {
    setError(null);
    setSelectedRepoId(repo.id);
    setNameTouched(true);
    setForm((current) => ({
      ...current,
      repoUrl: repo.html_url,
      name: repo.name.slice(0, 60),
      branch: repo.default_branch || "main",
    }));
    setGithubPickerOpen(false);
  };

  const update = (field: keyof typeof EMPTY_FORM, value: string) => {
    setError(null);
    setForm((current) => ({ ...current, [field]: value }));
  };

  const updateRepo = (value: string) => {
    setError(null);
    setSelectedRepoId(null);
    setForm((current) => ({
      ...current,
      repoUrl: value,
      name: nameTouched ? current.name : deriveName(value),
    }));
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    if (form.name.trim().length < 2) {
      setError("Project name must be at least 2 characters.");
      return;
    }
    if (!/^https?:\/\/github\.com\/[^/]+\/[^/]+\/?$/i.test(form.repoUrl.trim())) {
      setError("Enter a valid GitHub URL like https://github.com/owner/repository.");
      return;
    }

    const port = Number(form.containerPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      setError("App port must be a number between 1 and 65535.");
      return;
    }

    const envError = validateEnvVarDrafts(envRows);
    if (envError) {
      setError(envError);
      return;
    }

    const envVars = toEnvVarPayloads(envRows);
    const payload: CreateProjectPayload = {
      name: form.name.trim(),
      repoUrl: form.repoUrl.trim(),
      branch: form.branch.trim() || "main",
      testCommand: form.testCommand.trim(),
      dockerImage: form.dockerImage.trim(),
      containerPort: port,
      ...(customDockerfile.trim() ? { customDockerfile: customDockerfile.trim() } : {}),
      ...(form.customDomain.trim() ? { customDomain: form.customDomain.trim() } : {}),
      ...(envVars.length > 0 ? { envVars } : {}),
    };

    setSubmitting(true);
    try {
      const project = await api.createProject(payload);
      let deployment: Deployment | null = null;
      try {
        const res = await api.deployProject(project.id);
        deployment = res.deployment;
        pushToast({
          type: "info",
          title: "Deployment started",
          message: `${project.name} queued on branch ${project.branch}.`,
        });
      } catch (deployErr) {
        pushToast({
          type: "success",
          title: "Project created",
          message:
            deployErr instanceof Error
              ? `${project.name} saved (${deployErr.message}).`
              : `${project.name} saved. Click Deploy to build.`,
        });
      }
      onCreated(project, deployment);
      onClose();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Could not create project.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => !submitting && onClose()}
      labelledBy="add-project-title"
      className="max-w-[600px] overflow-hidden rounded-lg border border-line bg-panel shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
    >
      <div className="flex items-start justify-between gap-4 border-b border-line bg-chrome px-6 py-4">
        <div>
          <h2 id="add-project-title" className="text-[15px] font-semibold tracking-tight text-fg">
            New Project
          </h2>
          <p className="mt-0.5 text-[12px] text-dim">
            Connect any GitHub repository. DeployeDeck auto-detects the stack and configures HTTPS.
          </p>
        </div>
        <button
          type="button"
          disabled={submitting}
          onClick={onClose}
          className="icon-btn h-8 w-8"
          aria-label="Close"
        >
          <X className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 border-b border-danger/20 bg-danger/[0.06] px-6 py-2.5"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger" strokeWidth={1.75} />
          <p className="text-[11.5px] leading-5 text-danger/90">{error}</p>
        </div>
      ) : null}

      <form onSubmit={submit}>
        <div className="max-h-[70vh] space-y-5 overflow-y-auto px-6 py-5">
          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="repo-url" className="text-[12px] font-medium text-muted">
                GitHub Repository URL <span className="text-dim">*</span>
              </label>
              <button
                type="button"
                onClick={() => setGithubPickerOpen((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-md border border-line bg-raised px-2.5 py-1 text-[11px] font-medium text-fg transition-colors duration-150 hover:border-line-strong"
              >
                <Github className="h-3.5 w-3.5" strokeWidth={1.75} />
                {ghStatus?.connected
                  ? `Pick from @${ghStatus.username}`
                  : "Import from GitHub Account"}
              </button>
            </div>

            <div className="relative">
              <Github
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-dim"
                strokeWidth={1.75}
              />
              <input
                id="repo-url"
                value={form.repoUrl}
                onChange={(event) => updateRepo(event.target.value)}
                className="input-field pl-9 font-mono text-[12.5px]"
                placeholder="https://github.com/username/repository"
                autoFocus
                autoComplete="off"
                spellCheck={false}
              />
            </div>
            <p className="field-hint">
              {ghStatus?.connected
                ? `Connected as @${ghStatus.username} — supports both public and private repositories.`
                : "Paste any public GitHub URL, or connect your GitHub account for private repositories."}
            </p>
          </div>

          {githubPickerOpen ? (
            <div className="rounded-lg border border-line bg-canvas p-3.5 space-y-3">
              {ghStatusLoading ? (
                <div className="flex items-center justify-center gap-2 py-6 text-[12px] text-muted">
                  <Loader2 className="h-4 w-4 animate-spin text-fg" strokeWidth={1.75} />
                  Checking GitHub connection…
                </div>
              ) : !ghStatus?.connected ? (
                <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
                  <div>
                    <p className="text-[12.5px] font-medium text-fg">Connect GitHub Account</p>
                    <p className="mt-0.5 text-[11.5px] text-dim">
                      Authorize read access so you can browse and clone your private repositories.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      void api
                        .getGitHubConnectUrl()
                        .then(({ url }) => window.location.assign(url))
                        .catch((err) =>
                          setError(err instanceof Error ? err.message : "Could not start GitHub OAuth."),
                        );
                    }}
                    className="btn-primary h-8 shrink-0 px-3 text-[11.5px]"
                  >
                    <Github className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Authorize GitHub
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-mono text-[11.5px] text-fg">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#22c55e]" />
                      @{ghStatus.username}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void loadGitHubAccount()}
                        disabled={reposLoading}
                        className="icon-btn h-7 w-7"
                        title="Refresh repositories"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${reposLoading ? "animate-spin" : ""}`}
                          strokeWidth={1.75}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDisconnect()}
                        disabled={disconnecting}
                        className="btn-secondary h-7 px-2 text-[11px] hover:border-danger/30 hover:text-danger"
                      >
                        <LogOut className="h-3 w-3" strokeWidth={1.75} />
                        Disconnect
                      </button>
                    </div>
                  </div>

                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-dim"
                      strokeWidth={1.75}
                    />
                    <input
                      value={repoSearch}
                      onChange={(e) => setRepoSearch(e.target.value)}
                      placeholder="Filter repositories..."
                      className="input-field h-8 pl-8 font-mono text-[12px]"
                      autoComplete="off"
                      spellCheck={false}
                    />
                  </div>

                  {reposLoading ? (
                    <div className="flex items-center justify-center gap-2 py-6 text-[11.5px] text-muted">
                      <Loader2 className="h-4 w-4 animate-spin text-fg" strokeWidth={1.75} />
                      Loading repositories…
                    </div>
                  ) : filteredRepos.length === 0 ? (
                    <p className="py-4 text-center text-[11.5px] text-dim">
                      No matching repositories found.
                    </p>
                  ) : (
                    <div className="max-h-48 divide-y divide-line overflow-y-auto rounded-md border border-line bg-panel">
                      {filteredRepos.map((repo) => {
                        const isPicked = selectedRepoId === repo.id;
                        return (
                          <button
                            key={repo.id}
                            type="button"
                            onClick={() => selectGitHubRepo(repo)}
                            className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left transition-colors duration-150 hover:bg-raised"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span className="truncate font-mono text-[12px] text-fg">
                                  {repo.full_name}
                                </span>
                                {repo.private ? (
                                  <span className="inline-flex items-center gap-1 rounded border border-[#eab308]/25 bg-[#eab308]/10 px-1.5 py-0.5 text-[9.5px] font-medium text-[#eab308]">
                                    <Lock className="h-2.5 w-2.5" strokeWidth={1.75} />
                                    Private
                                  </span>
                                ) : null}
                              </div>
                              <p className="mt-0.5 font-mono text-[10.5px] text-dim">
                                {repo.default_branch} · updated {timeAgo(repo.updated_at)}
                              </p>
                            </div>
                            <span className="inline-flex h-6 items-center gap-1 rounded border border-line bg-raised px-2 text-[11px] text-fg">
                              {isPicked ? <Check className="h-3 w-3 text-[#22c55e]" /> : null}
                              Select
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          ) : null}

          <div>
            <label htmlFor="project-name" className="field-label">
              Project Name <span className="text-dim">*</span>
            </label>
            <input
              id="project-name"
              value={form.name}
              onChange={(event) => {
                setNameTouched(true);
                update("name", event.target.value);
              }}
              className="input-field font-mono text-[12.5px]"
              placeholder="e.g. flowers"
              autoComplete="off"
              maxLength={60}
            />
            <p className="field-hint">
              Display name and default subdomain slug for this project.
            </p>
          </div>

          <div className="rounded-lg border border-line bg-canvas">
            <button
              type="button"
              onClick={() => setOptionalOpen((prev) => !prev)}
              aria-expanded={optionalOpen}
              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-[12.5px] font-medium text-fg transition-colors duration-150 hover:bg-panel"
            >
              <span>Optional Settings (Custom Domain, Branch, Env Vars)</span>
              {optionalOpen ? (
                <ChevronDown className="h-4 w-4 text-dim" strokeWidth={1.75} />
              ) : (
                <ChevronRight className="h-4 w-4 text-dim" strokeWidth={1.75} />
              )}
            </button>

            {optionalOpen ? (
              <div className="space-y-5 border-t border-line px-4 py-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="custom-domain" className="field-label">
                      Custom Domain
                    </label>
                    <div className="relative">
                      <Globe
                        className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-dim"
                        strokeWidth={1.75}
                      />
                      <input
                        id="custom-domain"
                        value={form.customDomain}
                        onChange={(event) => update("customDomain", event.target.value)}
                        className="input-field pl-9 font-mono text-[12px]"
                        placeholder="e.g. aruu.duckdns.org"
                        autoComplete="off"
                        spellCheck={false}
                      />
                    </div>
                    <p className="field-hint">Optional primary HTTPS domain synced via Caddy.</p>
                  </div>

                  <div>
                    <label htmlFor="branch" className="field-label">
                      Git Branch
                    </label>
                    <div className="relative">
                      <GitBranch
                        className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-dim"
                        strokeWidth={1.75}
                      />
                      <input
                        id="branch"
                        value={form.branch}
                        onChange={(event) => update("branch", event.target.value)}
                        className="input-field pl-9 font-mono text-[12px]"
                        placeholder="main"
                        autoComplete="off"
                        spellCheck={false}
                      />
                    </div>
                    <p className="field-hint">Branch built on initial and webhook deploys.</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-[140px_minmax(0,1fr)]">
                  <div>
                    <label htmlFor="container-port" className="field-label">
                      App Port
                    </label>
                    <input
                      id="container-port"
                      type="number"
                      min={1}
                      max={65535}
                      value={form.containerPort}
                      onChange={(event) => update("containerPort", event.target.value)}
                      className="input-field font-mono text-[12px]"
                      placeholder="3000"
                    />
                    <p className="field-hint">Auto-detected when Dockerfile specifies EXPOSE.</p>
                  </div>

                  <div>
                    <label htmlFor="test-command" className="field-label">
                      Test Command
                    </label>
                    <div className="relative">
                      <TestTube2
                        className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-dim"
                        strokeWidth={1.75}
                      />
                      <input
                        id="test-command"
                        value={form.testCommand}
                        onChange={(event) => update("testCommand", event.target.value)}
                        className="input-field pl-9 font-mono text-[12px]"
                        placeholder="npm test (optional)"
                        autoComplete="off"
                        spellCheck={false}
                      />
                    </div>
                    <p className="field-hint">Aborts the build if this command exits non-zero.</p>
                  </div>
                </div>

                <div>
                  <label htmlFor="docker-image" className="field-label">
                    Docker Hub Image
                  </label>
                  <div className="relative">
                    <Plus
                      className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-dim"
                      strokeWidth={1.75}
                    />
                    <input
                      id="docker-image"
                      value={form.dockerImage}
                      onChange={(event) => update("dockerImage", event.target.value)}
                      className="input-field pl-9 font-mono text-[12px]"
                      placeholder="username/app (optional)"
                      autoComplete="off"
                      spellCheck={false}
                    />
                  </div>
                  <p className="field-hint">
                    Optional registry push target tagged per build version.
                  </p>
                </div>

                <div className="border-t border-line pt-4">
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

                <div className="border-t border-line pt-4">
                  <DockerfileTemplatePicker
                    customDockerfile={customDockerfile}
                    onChangeCustomDockerfile={(next) => {
                      setError(null);
                      setCustomDockerfile(next);
                    }}
                    onSuggestedPort={(suggestedPort) => update("containerPort", String(suggestedPort))}
                    disabled={submitting}
                  />
                </div>
              </div>
            ) : null}
          </div>
        </div>

        <div className="flex flex-col-reverse gap-2 border-t border-line bg-chrome px-6 py-4 sm:flex-row sm:items-center sm:justify-end">
          <button type="button" disabled={submitting} onClick={onClose} className="btn-secondary">
            Cancel
          </button>
          <button type="submit" disabled={submitting} className="btn-primary h-9 px-4">
            {submitting ? (
              <Loader2 className="h-[15px] w-[15px] animate-spin" strokeWidth={1.75} />
            ) : (
              <Rocket className="h-[15px] w-[15px]" strokeWidth={1.75} />
            )}
            {submitting ? "Creating & Deploying…" : "Create & Deploy"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

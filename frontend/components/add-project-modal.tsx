"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  AlertCircle,
  ArrowDownToLine,
  Github,
  GitBranch,
  Globe,
  Link2,
  Loader2,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Terminal,
  TestTube2,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import type {
  CreateProjectPayload,
  GitHubConnectionStatus,
  GitHubRepoItem,
  Project,
} from "@/lib/types";
import DockerfileGuide from "./dockerfile-guide";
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
  onCreated: (project: Project) => void;
}) {
  const [tab, setTab] = useState<"github" | "link">("github");
  const [form, setForm] = useState(EMPTY_FORM);
  const [nameTouched, setNameTouched] = useState(false);
  const [customDockerfile, setCustomDockerfile] = useState("");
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
    } catch (statusErr) {
      setError(statusErr instanceof Error ? statusErr.message : "Could not check GitHub status.");
    } finally {
      setGhStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setTab("github");
    setForm(EMPTY_FORM);
    setNameTouched(false);
    setCustomDockerfile("");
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
      onCreated(project);
      pushToast({
        type: "success",
        title: "Repository imported",
        message: `${project.name} (${repo.default_branch}) is ready to deploy.`,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not import repository.");
    } finally {
      setImportingRepoId(null);
    }
  };

  const update = (field: keyof typeof EMPTY_FORM, value: string) => {
    setError(null);
    setForm((current) => ({ ...current, [field]: value }));
  };

  const updateRepo = (value: string) => {
    setError(null);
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
      setError("Enter a GitHub URL like https://github.com/owner/repository.");
      return;
    }

    const port = Number(form.containerPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      setError("Container port must be a number between 1 and 65535.");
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
      onCreated(project);
      pushToast({
        type: "success",
        title: "Repository connected",
        message: `${project.name} is ready for its first deployment.`,
      });
      onClose();
    } catch (submitError) {
      setError(
        submitError instanceof Error ? submitError.message : "Could not connect the repository.",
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
      className="max-w-[640px] overflow-hidden rounded-lg border border-line bg-panel shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
    >
      <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
        <div className="flex items-center gap-3">
          <span className="grid h-9 w-9 place-items-center rounded-lg border border-line bg-raised text-fg">
            <Github className="h-4 w-4" strokeWidth={1.8} />
          </span>
          <div>
            <h2 id="add-project-title" className="text-[14px] font-medium text-fg">
              Connect repository
            </h2>
            <p className="mt-0.5 text-[11.5px] text-dim">
              Import from your GitHub account or paste a repository URL.
            </p>
          </div>
        </div>
        <button type="button" onClick={onClose} className="icon-btn h-7 w-7" aria-label="Close">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex items-center gap-1 border-b border-line bg-white/[0.012] px-5 py-2">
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
        <button
          type="button"
          onClick={() => {
            setError(null);
            setTab("link");
          }}
          className={`inline-flex h-7 items-center gap-1.5 rounded-md px-3 text-[11.5px] font-medium transition ${
            tab === "link"
              ? "border border-line-strong bg-raised text-fg"
              : "border border-transparent text-muted hover:text-fg"
          }`}
        >
          <Link2 className="h-3.5 w-3.5" />
          GitHub Repo Link
        </button>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 border-b border-danger/20 bg-danger/[0.06] px-5 py-2.5"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger" />
          <p className="text-[11.5px] leading-5 text-danger/90">{error}</p>
        </div>
      ) : null}

      {tab === "github" ? (
        <div className="max-h-[72vh] space-y-4 overflow-y-auto px-5 py-5">
          {ghStatusLoading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-[12px] text-muted">
              <Loader2 className="h-4 w-4 animate-spin text-accent" />
              Checking GitHub connection…
            </div>
          ) : !ghStatus?.connected ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-line bg-canvas px-6 py-10 text-center">
              <span className="grid h-11 w-11 place-items-center rounded-xl border border-line bg-panel text-fg">
                <Github className="h-5 w-5" />
              </span>
              <h3 className="mt-3.5 text-[13.5px] font-medium text-fg">
                Connect your GitHub Account
              </h3>
              <p className="mt-1.5 max-w-sm text-[11.5px] leading-5 text-dim">
                Authorize DeployDeck via GitHub OAuth to grant access to both public and private
                repositories for one-click imports and automatic private cloning.
              </p>

              <button
                type="button"
                onClick={() => {
                  setError(null);
                  void api
                    .getGitHubConnectUrl()
                    .then(({ url }) => {
                      window.location.assign(url);
                    })
                    .catch((err) => {
                      setError(
                        err instanceof Error
                          ? err.message
                          : "Could not start GitHub OAuth flow.",
                      );
                    });
                }}
                className="btn-primary mt-5 h-9 px-4 text-[12px]"
              >
                <Github className="h-3.5 w-3.5" />
                Connect GitHub Account
              </button>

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
                      <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                      <span className="truncate font-mono text-[12px] font-medium text-fg">
                        @{ghStatus.username}
                      </span>
                    </div>
                    <p className="text-[10px] text-dim">
                      Connected with access to public &amp; private repositories
                    </p>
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
                  Loading your repositories…
                </div>
              ) : filteredRepos.length === 0 ? (
                <div className="rounded-lg border border-line bg-[#08090c] px-4 py-8 text-center text-[11.5px] text-dim">
                  {repos.length === 0
                    ? "No repositories found on this GitHub account."
                    : `No repositories match "${repoSearch}".`}
                </div>
              ) : (
                <div className="max-h-[340px] divide-y divide-line overflow-y-auto rounded-lg border border-line bg-[#08090c]">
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
                          {importing ? "Importing…" : "Import"}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end border-t border-line pt-3">
            <button type="button" onClick={onClose} className="btn-secondary">
              Close
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit}>
          <div className="max-h-[65vh] space-y-6 overflow-y-auto px-5 py-5">
            <section>
              <div className="mb-3 flex items-center gap-2">
                <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-dim">
                  Repository
                </p>
                <span className="h-px flex-1 bg-line" />
              </div>

              <div>
                <label htmlFor="repo-url" className="field-label">
                  GitHub repository URL
                </label>
                <div className="relative">
                  <Github className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-dim" />
                  <input
                    id="repo-url"
                    value={form.repoUrl}
                    onChange={(event) => updateRepo(event.target.value)}
                    className="input-field pl-9 font-mono text-[12px]"
                    placeholder="https://github.com/owner/repository"
                    autoFocus
                    autoComplete="off"
                    spellCheck={false}
                  />
                </div>
                <p className="field-hint">
                  {ghStatus?.connected
                    ? `Private repo links will automatically clone using your connected GitHub account (@${ghStatus.username}).`
                    : "Public repositories work without credentials. Connect your GitHub Account in the first tab to clone private repositories."}
                </p>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="project-name" className="field-label">
                    Project name
                  </label>
                  <input
                    id="project-name"
                    value={form.name}
                    onChange={(event) => {
                      setNameTouched(true);
                      update("name", event.target.value);
                    }}
                    className="input-field"
                    placeholder="my-app"
                    autoComplete="off"
                    maxLength={60}
                  />
                </div>
                <div>
                  <label htmlFor="branch" className="field-label">
                    Branch
                  </label>
                  <div className="relative">
                    <GitBranch className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-dim" />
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
                </div>
              </div>

              <div className="mt-4">
                <label htmlFor="custom-domain" className="field-label">
                  Custom Domain <span className="font-normal text-dim">— optional</span>
                </label>
                <div className="relative">
                  <Globe className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-dim" />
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
                <p className="field-hint">
                  Routes this domain via Caddy with automatic HTTPS alongside your default
                  subdomain.
                </p>
              </div>
            </section>

            <DockerfileGuide />

            <section>
              <DockerfileTemplatePicker
                customDockerfile={customDockerfile}
                onChangeCustomDockerfile={(next) => {
                  setError(null);
                  setCustomDockerfile(next);
                }}
                onSuggestedPort={(suggestedPort) => update("containerPort", String(suggestedPort))}
                disabled={submitting}
              />
            </section>

            <section>
              <div className="mb-3 flex items-center gap-2">
                <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-dim">
                  Build &amp; runtime
                </p>
                <span className="h-px flex-1 bg-line" />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-[160px_minmax(0,1fr)]">
                <div>
                  <label htmlFor="container-port" className="field-label">
                    App port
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
                </div>
                <div>
                  <label htmlFor="test-command" className="field-label">
                    Test command <span className="font-normal text-dim">— optional</span>
                  </label>
                  <div className="relative">
                    <TestTube2 className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-dim" />
                    <input
                      id="test-command"
                      value={form.testCommand}
                      onChange={(event) => update("testCommand", event.target.value)}
                      className="input-field pl-9 font-mono text-[12px]"
                      placeholder="npm test"
                      autoComplete="off"
                      spellCheck={false}
                    />
                  </div>
                </div>
              </div>
              <p className="field-hint">
                The test command runs inside the cloned repository before the image is built. A
                non-zero exit code aborts the deployment.
              </p>

              <div className="mt-4">
                <label htmlFor="docker-image" className="field-label">
                  Docker Hub image <span className="font-normal text-dim">— optional</span>
                </label>
                <div className="relative">
                  <Plus className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-dim" />
                  <input
                    id="docker-image"
                    value={form.dockerImage}
                    onChange={(event) => update("dockerImage", event.target.value)}
                    className="input-field pl-9 font-mono text-[12px]"
                    placeholder="username/app"
                    autoComplete="off"
                    spellCheck={false}
                  />
                </div>
                <p className="field-hint">
                  When set, the image is pushed as{" "}
                  <code className="font-mono text-muted">image:v&lt;deploymentId&gt;</code>. Run{" "}
                  <code className="font-mono text-muted">docker login</code> on the host first.
                </p>
              </div>
            </section>

            <section>
              <EnvVarsEditor
                rows={envRows}
                onChange={(next) => {
                  setError(null);
                  setEnvRows(next);
                }}
                disabled={submitting}
                compact
              />
            </section>

            <div className="flex items-start gap-2.5 rounded-lg border border-accent/15 bg-accent/[0.04] px-3 py-2.5">
              <Terminal className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
              <p className="text-[11px] leading-5 text-muted">
                The application must listen on{" "}
                <code className="font-mono text-fg">0.0.0.0:{form.containerPort || "3000"}</code>{" "}
                inside the container. DeployDeck maps it to the next free host port starting at
                8001.
              </p>
            </div>
          </div>

          <div className="flex flex-col-reverse gap-2 border-t border-line bg-white/[0.012] px-5 py-3.5 sm:flex-row sm:items-center sm:justify-end">
            <button type="button" onClick={onClose} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="btn-primary">
              {submitting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Github className="h-3.5 w-3.5" />
              )}
              {submitting ? "Connecting…" : "Connect repository"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

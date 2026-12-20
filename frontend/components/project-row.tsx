"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  ChevronDown,
  ExternalLink,
  GitBranch,
  Github,
  Globe,
  KeyRound,
  Loader2,
  RefreshCw,
  Rocket,
  Save,
  ScrollText,
  TestTube2,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { api, resolveProjectLiveUrls } from "@/lib/api";
import { shortSha, timeAgo } from "@/lib/format";
import type { Commit, Deployment, Project } from "@/lib/types";
import EnvVarsEditor, {
  type EnvVarDraft,
  toEnvVarDrafts,
  toEnvVarPayloads,
  validateEnvVarDrafts,
} from "./env-vars-editor";
import StatusBadge from "./status-badge";
import { useToast } from "./toast-provider";

interface ProjectRowProps {
  project: Project;
  activeDeployment: Deployment | null;
  deploying: boolean;
  selected?: boolean;
  onToggleSelect?: (projectId: number) => void;
  onDeploy: (project: Project) => void;
  onDelete: (project: Project) => Promise<void>;
  onOpenLogs: (deployment: Deployment) => void;
  onSelectProject?: (project: Project) => void;
  onProjectUpdated?: (updated: Project) => void;
}

export default function ProjectRow({
  project,
  activeDeployment,
  deploying,
  selected = false,
  onToggleSelect,
  onDeploy,
  onDelete,
  onOpenLogs,
  onSelectProject,
  onProjectUpdated,
}: ProjectRowProps) {
  const { pushToast } = useToast();
  const [commits, setCommits] = useState<Commit[]>([]);
  const [commitsLoading, setCommitsLoading] = useState(true);
  const [commitsError, setCommitsError] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [domainOpen, setDomainOpen] = useState(false);
  const [domainDraft, setDomainDraft] = useState(project.customDomain || "");
  const [savingDomain, setSavingDomain] = useState(false);
  const [domainError, setDomainError] = useState<string | null>(null);
  const [envRows, setEnvRows] = useState<EnvVarDraft[]>([]);
  const [envLoading, setEnvLoading] = useState(false);
  const [envLoaded, setEnvLoaded] = useState(false);
  const [envReloadToken, setEnvReloadToken] = useState(0);
  const [envSaving, setEnvSaving] = useState(false);
  const [envDirty, setEnvDirty] = useState(false);
  const [envError, setEnvError] = useState<string | null>(null);

  const repoPath = useMemo(
    () => project.repoUrl.replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/i, ""),
    [project.repoUrl],
  );

  useEffect(() => {
    let cancelled = false;
    setCommitsLoading(true);
    setCommitsError(null);

    api
      .getCommits(project.id)
      .then((response) => {
        if (!cancelled) setCommits(response.commits);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setCommitsError(error instanceof Error ? error.message : "Could not load commits.");
        }
      })
      .finally(() => {
        if (!cancelled) setCommitsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [project.id, project.lastDeployedAt, refreshToken]);

  useEffect(() => {
    if (!expanded || envLoaded) return;

    let cancelled = false;
    setEnvLoading(true);
    setEnvError(null);

    api
      .getProjectEnv(project.id)
      .then((response) => {
        if (cancelled) return;
        setEnvRows(toEnvVarDrafts(response.vars));
        setEnvLoaded(true);
        setEnvDirty(false);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setEnvError(
          error instanceof Error ? error.message : "Could not load environment variables.",
        );
      })
      .finally(() => {
        if (!cancelled) setEnvLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [expanded, envLoaded, envReloadToken, project.id]);

  const saveEnv = async () => {
    const validationError = validateEnvVarDrafts(envRows);
    if (validationError) {
      setEnvError(validationError);
      return;
    }

    setEnvSaving(true);
    setEnvError(null);
    const revealedByKey = new Map(
      envRows.filter((row) => row.key.trim()).map((row) => [row.key.trim(), row.revealed]),
    );

    try {
      const response = await api.saveProjectEnv(project.id, toEnvVarPayloads(envRows));
      setEnvRows(
        toEnvVarDrafts(response.vars).map((row) => ({
          ...row,
          revealed: revealedByKey.get(row.key) ?? false,
        })),
      );
      setEnvDirty(false);
      setEnvLoaded(true);
      pushToast({
        type: "success",
        title: "Environment variables saved",
        message: `${project.name} (${response.vars.length} variable${response.vars.length === 1 ? "" : "s"}).`,
      });
    } catch (error) {
      setEnvError(
        error instanceof Error ? error.message : "Could not save environment variables.",
      );
    } finally {
      setEnvSaving(false);
    }
  };

  useEffect(() => {
    setDomainDraft(project.customDomain || "");
  }, [project.customDomain]);

  const { primaryUrl: appUrl, fallbackUrl } = resolveProjectLiveUrls(
    project.publicUrl,
    project.currentHostPort,
    project.customDomain,
  );
  const isLive =
    project.currentDeploymentStatus === "success" &&
    Boolean(project.currentHostPort) &&
    Boolean(appUrl);
  const building = Boolean(activeDeployment) || deploying;
  const latestCommit = commits[0];

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await onDelete(project);
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  const handleSaveDomain = async () => {
    if (savingDomain) return;
    setSavingDomain(true);
    setDomainError(null);
    try {
      const cleaned = domainDraft.trim();
      const res = await api.updateProjectDomain(project.id, cleaned || null);
      onProjectUpdated?.(res.project);
      setDomainOpen(false);
      pushToast({
        type: "success",
        title: res.project.customDomain ? "Custom domain updated" : "Custom domain cleared",
        message: res.project.customDomain
          ? `Live URL updated to https://${res.project.customDomain} and synced to Caddy.`
          : `Reverted to default subdomain (${res.project.publicUrl || project.slug}).`,
      });
    } catch (err) {
      setDomainError(err instanceof Error ? err.message : "Could not save custom domain.");
    } finally {
      setSavingDomain(false);
    }
  };

  return (
    <div className={`border-b border-line last:border-b-0 ${selected ? "bg-white/[0.025]" : ""}`}>
      <div className="flex items-start gap-3 px-4 py-4 transition hover:bg-white/[0.018] xl:grid xl:grid-cols-[24px_minmax(240px,1.3fr)_150px_minmax(200px,1fr)_240px] xl:items-center xl:gap-5">
        {onToggleSelect ? (
          <div className="flex shrink-0 items-center pt-2.5 xl:pt-0">
            <input
              type="checkbox"
              checked={selected}
              onChange={() => onToggleSelect(project.id)}
              aria-label={`Select ${project.name}`}
              className="h-3.5 w-3.5 cursor-pointer rounded border border-line bg-[#0a0b0d] accent-accent"
            />
          </div>
        ) : null}
        <div className="min-w-0 flex-1 space-y-3 xl:contents">
          <div className="flex min-w-0 items-center gap-3">
          <span className="relative grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-line bg-raised">
            <Github className="h-4 w-4 text-muted" strokeWidth={1.8} />
            {isLive ? (
              <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-panel bg-accent" />
            ) : null}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              {onSelectProject ? (
                <button
                  type="button"
                  onClick={() => onSelectProject(project)}
                  className="truncate text-left text-[13px] font-medium text-fg transition hover:text-accent"
                >
                  {project.name}
                </button>
              ) : (
                <p className="truncate text-[13px] font-medium text-fg">{project.name}</p>
              )}
              <a
                href={project.repoUrl}
                target="_blank"
                rel="noreferrer"
                className="shrink-0 text-dim transition hover:text-fg"
                title="Open repository on GitHub"
              >
                <ExternalLink className="h-3 w-3" />
              </a>
              {(project.detectedFramework || project.framework) ? (
                <span className="rounded border border-line bg-raised px-1.5 py-0.5 font-mono text-[9.5px] text-muted">
                  Framework: {project.detectedFramework || project.framework}
                </span>
              ) : null}
            </div>
            <div className="mt-1 flex min-w-0 items-center gap-1.5 text-[10.5px] text-dim">
              <span className="truncate font-mono" title={repoPath}>
                {repoPath}
              </span>
              <span className="text-line-strong">·</span>
              <span className="inline-flex shrink-0 items-center gap-1">
                <GitBranch className="h-2.5 w-2.5" />
                {project.branch}
              </span>
              {project.testCommand ? (
                <span className="hidden shrink-0 items-center gap-1 sm:inline-flex" title={project.testCommand}>
                  <span className="text-line-strong">·</span>
                  <TestTube2 className="h-2.5 w-2.5" />
                  tests
                </span>
              ) : null}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 xl:block">
          <StatusBadge
            status={activeDeployment?.status ?? project.currentDeploymentStatus ?? "idle"}
          />
          <div className="min-w-0 xl:mt-1.5">
            {activeDeployment ? (
              <p className="truncate text-[10.5px] text-muted">
                deploy #{activeDeployment.id} running
              </p>
            ) : isLive && appUrl ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <a
                  href={appUrl}
                  target="_blank"
                  rel="noreferrer"
                  title={appUrl}
                  className="inline-flex max-w-[140px] items-center gap-1 font-mono text-[10px] text-accent transition hover:text-[#c2f56f]"
                >
                  <span className="truncate">{appUrl.replace(/^https?:\/\//, "")}</span>
                  <ArrowUpRight className="h-2.5 w-2.5 shrink-0" />
                </a>
                {fallbackUrl ? (
                  <a
                    href={fallbackUrl}
                    target="_blank"
                    rel="noreferrer"
                    title={`Fallback: ${fallbackUrl}`}
                    className="font-mono text-[9.5px] text-dim transition hover:text-fg"
                  >
                    :{project.currentHostPort}
                  </a>
                ) : null}
              </div>
            ) : (
              <p className="truncate text-[10.5px] text-dim">
                {project.lastDeployedAt ? timeAgo(project.lastDeployedAt) : "never deployed"}
              </p>
            )}
          </div>
        </div>

        <div className="min-w-0 xl:pr-2">
          {commitsLoading ? (
            <div className="space-y-1.5">
              <div className="skeleton h-2.5 w-44 max-w-full" />
              <div className="skeleton h-2 w-32" />
            </div>
          ) : commitsError ? (
            <button
              type="button"
              onClick={() => setRefreshToken((token) => token + 1)}
              className="flex items-center gap-1.5 text-[10.5px] text-warn transition hover:text-[#fcd34d]"
              title={commitsError}
            >
              <TriangleAlert className="h-3 w-3" />
              Commit feed unavailable · retry
            </button>
          ) : latestCommit ? (
            <a
              href={latestCommit.url}
              target="_blank"
              rel="noreferrer"
              className="group/commit block min-w-0"
            >
              <p className="truncate text-[11.5px] text-muted transition group-hover/commit:text-fg">
                {latestCommit.message}
              </p>
              <p className="mt-0.5 truncate font-mono text-[10px] text-dim">
                {latestCommit.shortSha} · {latestCommit.author} · {timeAgo(latestCommit.date)}
              </p>
            </a>
          ) : (
            <p className="text-[10.5px] text-dim">No commits on this branch</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 xl:justify-end">
          <button
            type="button"
            onClick={() => onDeploy(project)}
            disabled={building}
            className={`h-7 px-2.5 text-[11px] ${
              building ? "btn-secondary" : "btn-primary"
            }`}
          >
            {building ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Rocket className="h-3 w-3" />
            )}
            {deploying ? "Queuing" : activeDeployment ? "Running" : "Deploy"}
          </button>

          {activeDeployment ? (
            <button
              type="button"
              onClick={() => onOpenLogs(activeDeployment)}
              className="icon-btn h-7 w-7"
              title="Stream build logs"
            >
              <ScrollText className="h-3.5 w-3.5" />
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => {
              setDomainError(null);
              setDomainDraft(project.customDomain || "");
              setDomainOpen((cur) => !cur);
            }}
            className={`btn-secondary h-7 px-2 text-[11px] ${
              project.customDomain ? "border-accent/30 text-accent" : ""
            }`}
            title={
              project.customDomain
                ? `Custom domain: ${project.customDomain}`
                : "Set custom domain"
            }
          >
            <Globe className="h-3 w-3" />
            Domain
          </button>

          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="btn-secondary h-7 px-2 text-[11px]"
            title="Configure environment variables"
          >
            <KeyRound className="h-3 w-3" />
            Env
          </button>

          <button
            type="button"
            onClick={() => setExpanded((current) => !current)}
            className="icon-btn h-7 w-7"
            aria-expanded={expanded}
            aria-controls={`project-details-${project.id}`}
            title={expanded ? "Hide details" : "Show details"}
          >
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform duration-150 ${
                expanded ? "rotate-180" : ""
              }`}
            />
          </button>

          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="icon-btn h-7 w-7 hover:border-danger/30 hover:text-danger"
            title={`Delete ${project.name}`}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
        </div>
      </div>

      {domainOpen ? (
        <div className="border-t border-line bg-[#0a0b0d] px-4 py-3">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <Globe className="h-3.5 w-3.5 shrink-0 text-accent" />
              <input
                value={domainDraft}
                onChange={(e) => {
                  setDomainError(null);
                  setDomainDraft(e.target.value);
                }}
                placeholder="e.g. aruu.duckdns.org"
                disabled={savingDomain}
                className="input-field h-8 flex-1 font-mono text-[11.5px]"
                autoComplete="off"
                spellCheck={false}
              />
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => void handleSaveDomain()}
                disabled={savingDomain}
                className="btn-primary h-8 px-3 text-[11px]"
              >
                {savingDomain ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Save className="h-3 w-3" />
                )}
                Save Domain
              </button>
              {project.customDomain ? (
                <button
                  type="button"
                  onClick={() => {
                    setDomainDraft("");
                    setDomainError(null);
                  }}
                  disabled={savingDomain}
                  className="btn-secondary h-8 px-2.5 text-[11px]"
                >
                  Clear
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setDomainOpen(false)}
                disabled={savingDomain}
                className="btn-secondary h-8 px-2.5 text-[11px]"
              >
                Cancel
              </button>
            </div>
          </div>
          {domainError ? (
            <p className="mt-2 text-[11px] text-danger">{domainError}</p>
          ) : (
            <p className="mt-1.5 text-[10.5px] text-dim">
              Leave blank and save to remove the custom domain. Caddy updates live without
              rebuilding.
            </p>
          )}
        </div>
      ) : null}

      {confirmDelete ? (
        <div className="flex flex-col gap-3 border-t border-danger/15 bg-danger/[0.045] px-4 py-3 sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 items-start gap-2">
            <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger" />
            <p className="text-[11.5px] leading-5 text-muted">
              Delete <span className="font-medium text-fg">{project.name}</span>? This stops its
              container and removes its deployment records, logs and workspace.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => void handleDelete()}
              disabled={deleting}
              className="btn-danger h-7 px-2.5 text-[11px]"
            >
              {deleting ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
              {deleting ? "Deleting…" : "Delete project"}
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="btn-secondary h-7 px-2.5 text-[11px]"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {expanded ? (
        <div
          id={`project-details-${project.id}`}
          className="grid gap-6 border-t border-line bg-[#0a0b0d] px-4 py-4 md:grid-cols-2"
        >
          <div>
            <div className="flex items-center justify-between gap-3">
              <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-dim">
                Recent commits
              </p>
              <button
                type="button"
                onClick={() => setRefreshToken((token) => token + 1)}
                className="inline-flex items-center gap-1 text-[10px] text-dim transition hover:text-fg"
                title="Refresh commits"
              >
                <RefreshCw className={`h-3 w-3 ${commitsLoading ? "animate-spin" : ""}`} />
                Refresh
              </button>
            </div>

            <div className="mt-2.5 overflow-hidden rounded-md border border-line bg-panel/60">
              {commitsLoading ? (
                <div className="space-y-2 p-3">
                  {[0, 1, 2, 3, 4].map((row) => (
                    <div key={row} className="flex items-center gap-2">
                      <div className="skeleton h-3 w-12" />
                      <div className="skeleton h-3 flex-1" />
                    </div>
                  ))}
                </div>
              ) : commitsError ? (
                <div className="p-3">
                  <p className="text-[11px] leading-5 text-warn">{commitsError}</p>
                  <button
                    type="button"
                    onClick={() => setRefreshToken((token) => token + 1)}
                    className="mt-1 text-[10.5px] font-medium text-warn hover:text-[#fcd34d]"
                  >
                    Try again
                  </button>
                </div>
              ) : commits.length === 0 ? (
                <p className="p-3 text-[11px] text-dim">No commits found on this branch.</p>
              ) : (
                commits.map((commit, commitIndex) => (
                  <a
                    key={commit.sha}
                    href={commit.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-start gap-2.5 border-b border-line/60 px-3 py-2 transition last:border-b-0 hover:bg-white/[0.025]"
                  >
                    <span
                      className={`mt-0.5 shrink-0 font-mono text-[10px] ${
                        commitIndex === 0 ? "text-accent" : "text-dim"
                      }`}
                    >
                      {commit.shortSha}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[11px] text-muted">{commit.message}</span>
                      <span className="mt-0.5 block truncate text-[9.5px] text-dim">
                        {commit.author} · {timeAgo(commit.date)}
                      </span>
                    </span>
                  </a>
                ))
              )}
            </div>
          </div>

          <div>
            <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-dim">
              Configuration
            </p>
            <dl className="mt-2.5 grid grid-cols-[118px_minmax(0,1fr)] gap-y-2.5 rounded-md border border-line bg-panel/60 p-3 text-[11px]">
              <dt className="text-dim">Branch</dt>
              <dd className="font-mono text-muted">{project.branch}</dd>
              <dt className="text-dim">Container port</dt>
              <dd className="font-mono text-muted">
                {project.containerPort}
                {project.currentHostPort ? (
                  <span className="text-dim"> → host :{project.currentHostPort}</span>
                ) : null}
              </dd>
              <dt className="text-dim">Test command</dt>
              <dd className="truncate font-mono text-muted" title={project.testCommand || ""}>
                {project.testCommand || <span className="text-dim">not configured</span>}
              </dd>
              <dt className="text-dim">Docker Hub</dt>
              <dd className="truncate font-mono text-muted" title={project.dockerImage || ""}>
                {project.dockerImage || <span className="text-dim">local image only</span>}
              </dd>
              <dt className="text-dim">Current image</dt>
              <dd
                className="truncate font-mono text-muted"
                title={project.currentDeploymentImage || ""}
              >
                {project.currentDeploymentImage || (
                  <span className="text-dim">no successful build</span>
                )}
              </dd>
            </dl>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              {isLive && appUrl ? (
                <>
                  <a
                    href={appUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-7 items-center gap-1.5 rounded-md border border-accent/20 bg-accent/[0.07] px-2.5 text-[10.5px] font-medium text-accent transition hover:bg-accent/[0.12]"
                  >
                    Visit Live Site
                    <ArrowUpRight className="h-3 w-3" />
                  </a>
                  {fallbackUrl ? (
                    <a
                      href={fallbackUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="btn-secondary h-7 px-2.5 font-mono text-[10px]"
                    >
                      Direct :{project.currentHostPort}
                      <ArrowUpRight className="h-3 w-3" />
                    </a>
                  ) : null}
                </>
              ) : (
                <span className="text-[10.5px] text-dim">No live deployment for this project.</span>
              )}
              {latestCommit ? (
                <a
                  href={latestCommit.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-7 items-center gap-1.5 px-1 text-[10.5px] text-dim transition hover:text-fg"
                >
                  View on GitHub
                  <ExternalLink className="h-2.5 w-2.5" />
                </a>
              ) : null}
            </div>

            <p className="mt-3 truncate font-mono text-[9.5px] text-dim" title={project.imageBase}>
              image base · {project.imageBase}
            </p>
          </div>

          <div className="border-t border-line pt-4 md:col-span-2">
            {envError ? (
              <div
                role="alert"
                className="mb-3 flex items-start gap-2 rounded-md border border-danger/20 bg-danger/[0.06] px-3 py-2"
              >
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger" />
                <p className="text-[11px] leading-5 text-danger/90">{envError}</p>
              </div>
            ) : null}

            {envLoading && !envLoaded ? (
              <div className="space-y-2 rounded-md border border-line bg-panel/60 p-3">
                <div className="skeleton h-4 w-44" />
                <div className="skeleton h-8 w-full" />
              </div>
            ) : (
              <div className="space-y-3 rounded-md border border-line bg-panel/60 p-3.5">
                <EnvVarsEditor
                  rows={envRows}
                  onChange={(next) => {
                    setEnvRows(next);
                    setEnvDirty(true);
                    setEnvError(null);
                  }}
                  disabled={envSaving}
                />

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-3">
                  <span className="text-[10.5px] text-dim">
                    {envDirty
                      ? "Unsaved changes — redeploy after saving to apply to running containers."
                      : "Synced with database and runtime env file."}
                  </span>
                  <div className="flex items-center gap-2">
                    {!envLoaded ? (
                      <button
                        type="button"
                        onClick={() => setEnvReloadToken((token) => token + 1)}
                        className="btn-secondary h-7 px-2.5 text-[11px]"
                      >
                        Retry load
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => void saveEnv()}
                      disabled={envSaving || (!envDirty && envLoaded)}
                      className="btn-primary h-7 px-3 text-[11px]"
                    >
                      {envSaving ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Save className="h-3 w-3" />
                      )}
                      {envSaving ? "Saving…" : "Save variables"}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

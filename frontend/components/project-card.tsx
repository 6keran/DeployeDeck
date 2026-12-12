"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowUpRight,
  ExternalLink,
  GitBranch,
  Github,
  Loader2,
  Radio,
  RefreshCw,
  Rocket,
  TestTube2,
  Trash2,
} from "lucide-react";
import { api, deployedAppUrl } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import type { Commit, Deployment, Project } from "@/lib/types";
import StatusBadge from "./status-badge";

interface ProjectCardProps {
  project: Project;
  activeDeployment: Deployment | null;
  deploying: boolean;
  onDeploy: (project: Project) => void;
  onDelete: (project: Project) => Promise<void>;
  onOpenLogs: (deployment: Deployment) => void;
  index?: number;
}

export default function ProjectCard({
  project,
  activeDeployment,
  deploying,
  onDeploy,
  onDelete,
  onOpenLogs,
  index = 0,
}: ProjectCardProps) {
  const [commits, setCommits] = useState<Commit[]>([]);
  const [commitsLoading, setCommitsLoading] = useState(true);
  const [commitsError, setCommitsError] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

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

  const appUrl = deployedAppUrl(project.currentHostPort);
  const isLive =
    project.currentDeploymentStatus === "success" && Boolean(project.currentHostPort) && Boolean(appUrl);
  const building = Boolean(activeDeployment) || deploying;

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await onDelete(project);
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  return (
    <motion.article
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index * 0.06, 0.3), duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      className="group relative flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-zinc-900/35 backdrop-blur-sm transition-colors duration-300 hover:border-white/[0.16]"
    >
      <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-emerald-400/30 to-transparent opacity-0 transition-opacity duration-500 group-hover:opacity-100" />

      <div className="flex items-start justify-between gap-3 p-5 pb-4">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.035] text-zinc-400">
            <Github className="h-[18px] w-[18px]" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="truncate text-sm font-semibold tracking-tight text-zinc-100">
                {project.name}
              </h3>
              <a
                href={project.repoUrl}
                target="_blank"
                rel="noreferrer"
                className="shrink-0 text-zinc-600 transition hover:text-zinc-300"
                title="Open repository on GitHub"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
            <p className="mt-0.5 truncate font-mono text-[11px] text-zinc-500">{repoPath}</p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className="code-chip">
                <GitBranch className="h-3 w-3 text-zinc-500" />
                {project.branch}
              </span>
              {project.dockerImage ? (
                <span className="code-chip" title={`Pushes to ${project.dockerImage}`}>
                  <ArrowUpRight className="h-3 w-3 text-sky-400/80" />
                  {project.dockerImage}
                </span>
              ) : null}
              {project.testCommand ? (
                <span className="code-chip" title={project.testCommand}>
                  <TestTube2 className="h-3 w-3 text-amber-400/80" />
                  tests
                </span>
              ) : null}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <AnimatePresence initial={false} mode="wait">
            {confirmDelete ? (
              <motion.div
                key="confirm"
                initial={{ opacity: 0, x: 8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 8 }}
                className="flex items-center gap-1 rounded-lg border border-rose-500/20 bg-rose-500/[0.06] p-1"
              >
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={deleting}
                  className="rounded-md px-2 py-1 text-[10px] font-semibold text-rose-300 transition hover:bg-rose-500/10 disabled:opacity-50"
                >
                  {deleting ? "Deleting…" : "Confirm"}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="rounded-md px-1.5 py-1 text-[10px] text-zinc-400 transition hover:bg-white/5"
                >
                  Cancel
                </button>
              </motion.div>
            ) : (
              <motion.button
                key="delete"
                type="button"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setConfirmDelete(true)}
                className="icon-button h-8 w-8 border-transparent bg-transparent opacity-0 transition group-hover:opacity-100 hover:border-rose-500/20 hover:text-rose-400"
                aria-label={`Delete ${project.name}`}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </motion.button>
            )}
          </AnimatePresence>
        </div>
      </div>

      <div className="mx-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          {project.currentDeploymentStatus ? (
            <StatusBadge status={project.currentDeploymentStatus} />
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-zinc-500">
              <span className="h-1.5 w-1.5 rounded-full bg-zinc-600" />
              Not deployed
            </span>
          )}
          <span className="truncate text-[10px] text-zinc-600">
            {project.lastDeployedAt
              ? `deployed ${timeAgo(project.lastDeployedAt)}`
              : "connect and deploy when ready"}
          </span>
        </div>

        {isLive && appUrl ? (
          <a
            href={appUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-emerald-500/20 bg-emerald-500/[0.07] px-2 py-1 font-mono text-[10px] text-emerald-300 transition hover:bg-emerald-500/[0.12]"
          >
            <Radio className="h-3 w-3" />
            :{project.currentHostPort}
            <ExternalLink className="h-2.5 w-2.5 opacity-60" />
          </a>
        ) : (
          <span className="font-mono text-[10px] text-zinc-600">
            app :{project.containerPort}
          </span>
        )}
      </div>

      <AnimatePresence initial={false}>
        {activeDeployment ? (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="mx-5 mt-3 overflow-hidden"
          >
            <div className="flex items-center gap-2 rounded-lg border border-sky-500/20 bg-sky-500/[0.06] px-3 py-2">
              <span className="relative flex h-1.5 w-1.5 shrink-0">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-sky-400 opacity-60" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-sky-400" />
              </span>
              <p className="min-w-0 flex-1 truncate text-[11px] text-sky-200">
                Deployment #{activeDeployment.id} is {activeDeployment.status}
              </p>
              <button
                type="button"
                onClick={() => onOpenLogs(activeDeployment)}
                className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-sky-300 transition hover:text-sky-200"
              >
                Live logs
              </button>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <div className="flex-1 px-5 pb-4 pt-4">
        <div className="flex items-center justify-between gap-3">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-600">
            Latest commits
          </p>
          <button
            type="button"
            onClick={() => setRefreshToken((token) => token + 1)}
            className="inline-flex items-center gap-1 text-[10px] text-zinc-600 transition hover:text-zinc-300"
            title="Refresh commits"
          >
            <RefreshCw className={`h-3 w-3 ${commitsLoading ? "animate-spin" : ""}`} />
            refresh
          </button>
        </div>

        <div className="mt-3">
          {commitsLoading ? (
            <div className="space-y-2.5">
              {[0, 1, 2, 3].map((row) => (
                <div key={row} className="flex items-center gap-2.5">
                  <span className="skeleton h-5 w-12" />
                  <span className="skeleton h-3 flex-1" />
                </div>
              ))}
            </div>
          ) : commitsError ? (
            <div className="rounded-lg border border-amber-500/15 bg-amber-500/[0.04] px-3 py-2.5">
              <p className="line-clamp-2 text-[11px] leading-5 text-amber-300/90">{commitsError}</p>
              <button
                type="button"
                onClick={() => setRefreshToken((token) => token + 1)}
                className="mt-1 text-[10px] font-medium text-amber-300 transition hover:text-amber-200"
              >
                Try again
              </button>
            </div>
          ) : commits.length === 0 ? (
            <p className="text-[11px] text-zinc-600">No commits found on this branch.</p>
          ) : (
            <div className="relative ml-1 border-l border-white/[0.07] pl-4">
              {commits.map((commit, commitIndex) => (
                <a
                  key={commit.sha}
                  href={commit.url}
                  target="_blank"
                  rel="noreferrer"
                  className="group/commit relative block pb-3 last:pb-0"
                >
                  <span
                    className={`absolute -left-[20.5px] top-1.5 h-1.5 w-1.5 rounded-full ring-4 ring-zinc-950/90 ${
                      commitIndex === 0 ? "bg-emerald-400" : "bg-zinc-700"
                    }`}
                  />
                  <div className="flex items-start gap-2">
                    <span className="mt-0.5 shrink-0 rounded border border-white/[0.07] bg-white/[0.03] px-1.5 py-0.5 font-mono text-[9px] text-zinc-500 group-hover/commit:border-white/15 group-hover/commit:text-zinc-300">
                      {commit.shortSha}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[11px] text-zinc-300 transition group-hover/commit:text-zinc-100">
                        {commit.message}
                      </span>
                      <span className="mt-0.5 flex items-center gap-1 text-[9px] text-zinc-600">
                        <span className="truncate">{commit.author}</span>
                        <span>·</span>
                        <span className="shrink-0">{timeAgo(commit.date)}</span>
                      </span>
                    </span>
                  </div>
                </a>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="border-t border-white/[0.06] bg-white/[0.012] p-4">
        <button
          type="button"
          onClick={() => onDeploy(project)}
          disabled={building}
          className="btn-primary w-full"
        >
          {building ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              {deploying ? "Queuing deployment…" : "Pipeline running…"}
            </>
          ) : (
            <>
              <Rocket className="h-4 w-4" />
              Deploy latest
            </>
          )}
        </button>
        <div className="mt-2 flex items-center justify-center gap-1.5 text-[9px] uppercase tracking-[0.14em] text-zinc-600">
          <Radio className="h-2.5 w-2.5" />
          push-to-deploy webhook ready
        </div>
      </div>
    </motion.article>
  );
}

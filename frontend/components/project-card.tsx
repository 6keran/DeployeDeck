"use client";

import { useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  GitBranch,
  GitCommitHorizontal,
  Loader2,
  Rocket,
  RotateCw,
  ScrollText,
  Square,
} from "lucide-react";
import { resolveProjectLiveUrls } from "@/lib/api";
import { shortSha, timeAgo } from "@/lib/format";
import type { Deployment, Project } from "@/lib/types";
import StatusBadge from "./status-badge";
import { useToast } from "./toast-provider";

interface ProjectCardProps {
  project: Project;
  activeDeployment: Deployment | null;
  deploying: boolean;
  actionBusy?: "restart" | "stop" | null;
  selectMode: boolean;
  selected: boolean;
  onToggleSelect: (projectId: number) => void;
  onDeploy: (project: Project) => void;
  onRestart?: (project: Project) => void;
  onStop?: (project: Project) => void;
  onOpenLogs: (project: Project) => void;
  onOpenSettings?: (project: Project) => void;
  onSelectProject?: (project: Project) => void;
}

export default function ProjectCard({
  project,
  activeDeployment,
  deploying,
  actionBusy = null,
  selectMode,
  selected,
  onToggleSelect,
  onDeploy,
  onRestart,
  onStop,
  onOpenLogs,
  onOpenSettings,
  onSelectProject,
}: ProjectCardProps) {
  const { pushToast } = useToast();
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedCommit, setCopiedCommit] = useState(false);
  const [copiedPort, setCopiedPort] = useState(false);

  const building = Boolean(activeDeployment) || deploying;
  const hasDeployment = Boolean(project.currentDeploymentId || project.currentHostPort);
  const isStopped = project.currentDeploymentStatus === "stopped" || !project.currentHostPort;
  const badgeStatus = building
    ? "building"
    : project.currentDeploymentStatus === "success"
      ? "live"
      : project.currentDeploymentStatus === "failed"
        ? "failed"
        : "stopped";

  const { primaryUrl } = resolveProjectLiveUrls(
    project.publicUrl,
    project.currentHostPort,
    project.customDomain,
  );

  const portDisplay = project.currentHostPort ?? project.containerPort;
  const deployedDisplay = project.lastDeployedAt
    ? timeAgo(project.lastDeployedAt)
    : "Never deployed";
  const commitShort = project.currentCommitSha ? shortSha(project.currentCommitSha) : null;

  const copyText = async (value: string, setFlag: (next: boolean) => void) => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = value;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
    }
    setFlag(true);
    pushToast({ type: "success", title: "Copied", message: value });
    window.setTimeout(() => setFlag(false), 1_600);
  };

  const copyUrl = async () => {
    if (!primaryUrl) return;
    await copyText(primaryUrl, setCopiedUrl);
  };

  return (
    <article
      className={`flex flex-col justify-between rounded-lg border p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] transition-colors duration-150 ${
        selected
          ? "border-[#fafafa] bg-raised"
          : "border-line bg-panel hover:border-line-strong"
      }`}
    >
      <div>
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            {selectMode ? (
              <input
                type="checkbox"
                checked={selected}
                onChange={() => onToggleSelect(project.id)}
                aria-label={`Select ${project.name}`}
                className="h-4 w-4 shrink-0 cursor-pointer rounded border border-line bg-raised accent-[#fafafa]"
              />
            ) : null}
            {onSelectProject ? (
              <button
                type="button"
                onClick={() => onSelectProject(project)}
                className="truncate rounded text-left text-[15px] font-semibold tracking-tight text-fg transition-colors duration-150 hover:text-muted"
              >
                {project.name}
              </button>
            ) : (
              <h3 className="truncate text-[15px] font-semibold tracking-tight text-fg">
                {project.name}
              </h3>
            )}
          </div>

          <StatusBadge status={badgeStatus} />
        </div>

        <div className="mt-3 min-h-[24px]">
          {primaryUrl ? (
            <div className="flex items-center gap-1.5">
              <a
                href={primaryUrl}
                target="_blank"
                rel="noreferrer"
                title={primaryUrl}
                className="inline-flex min-w-0 items-center gap-1.5 rounded font-mono text-[12px] text-muted transition-colors duration-150 hover:text-fg"
              >
                <span className="truncate">{primaryUrl.replace(/^https?:\/\//, "")}</span>
                <ExternalLink
                  className="h-[15px] w-[15px] shrink-0 text-dim"
                  strokeWidth={1.75}
                />
              </a>
              <button
                type="button"
                onClick={() => void copyUrl()}
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border border-transparent text-dim transition-colors duration-150 hover:border-line hover:bg-raised hover:text-fg"
                title="Copy live URL"
                aria-label={`Copy URL for ${project.name}`}
              >
                {copiedUrl ? (
                  <Check className="h-[14px] w-[14px] text-[#22c55e]" strokeWidth={1.75} />
                ) : (
                  <Copy className="h-[14px] w-[14px]" strokeWidth={1.75} />
                )}
              </button>
            </div>
          ) : (
            <span className="block font-mono text-[12px] text-dim">
              Pending first deployment
            </span>
          )}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="chip" title={`Branch: ${project.branch}`}>
            <GitBranch className="h-3 w-3 text-dim" strokeWidth={1.75} />
            <span className="max-w-[110px] truncate">{project.branch}</span>
          </span>

          {commitShort && project.currentCommitSha ? (
            <button
              type="button"
              onClick={() => void copyText(project.currentCommitSha || commitShort, setCopiedCommit)}
              className="chip cursor-pointer tabular-nums transition-colors duration-150 hover:border-line-strong hover:text-fg"
              title={`Copy commit ${project.currentCommitSha}${project.currentCommitMessage ? ` (${project.currentCommitMessage})` : ""}`}
            >
              {copiedCommit ? (
                <Check className="h-3 w-3 text-[#22c55e]" strokeWidth={1.75} />
              ) : (
                <GitCommitHorizontal className="h-3 w-3 text-dim" strokeWidth={1.75} />
              )}
              <span>{commitShort}</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => void copyText(String(portDisplay), setCopiedPort)}
            className="chip cursor-pointer tabular-nums transition-colors duration-150 hover:border-line-strong hover:text-fg"
            title={`Copy port ${portDisplay}`}
          >
            {copiedPort ? <Check className="h-3 w-3 text-[#22c55e]" strokeWidth={1.75} /> : null}
            :{portDisplay}
          </button>

          <span
            className="chip"
            title={project.autoDeploy ? "Auto-Deploy on Push enabled" : "Manual deploys only"}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                project.autoDeploy ? "bg-[#22c55e]" : "bg-[#71717a]"
              }`}
            />
            {project.autoDeploy ? "Auto" : "Manual"}
          </span>

          <span className="ml-auto font-mono text-[11px] tabular-nums text-dim">
            {deployedDisplay}
          </span>
        </div>
      </div>

      <div className="mt-4 flex items-center gap-1.5 border-t border-line pt-3.5">
        {onSelectProject ? (
          <button
            type="button"
            onClick={() => onSelectProject(project)}
            className="btn-secondary h-8 flex-1 text-[12px]"
          >
            <ExternalLink className="h-[14px] w-[14px] text-muted" strokeWidth={1.75} />
            Open
          </button>
        ) : onOpenSettings ? (
          <button
            type="button"
            onClick={() => onOpenSettings(project)}
            className="btn-secondary h-8 flex-1 text-[12px]"
          >
            Open
          </button>
        ) : null}

        <button
          type="button"
          onClick={() => onDeploy(project)}
          disabled={building || Boolean(actionBusy)}
          className="btn-primary h-8 flex-1 text-[12px]"
        >
          {building ? (
            <Loader2 className="h-[15px] w-[15px] animate-spin" strokeWidth={1.75} />
          ) : (
            <Rocket className="h-[15px] w-[15px]" strokeWidth={1.75} />
          )}
          {building ? "Building…" : "Deploy"}
        </button>

        <button
          type="button"
          onClick={() => onOpenLogs(project)}
          className="btn-secondary h-8 px-2.5 text-[12px]"
        >
          <ScrollText className="h-[14px] w-[14px] text-muted" strokeWidth={1.75} />
          Logs
        </button>

        {hasDeployment && onRestart ? (
          <button
            type="button"
            onClick={() => onRestart(project)}
            disabled={building || Boolean(actionBusy)}
            className="icon-btn h-8 w-8 shrink-0"
            title="Restart running container"
            aria-label={`Restart ${project.name}`}
          >
            {actionBusy === "restart" ? (
              <Loader2 className="h-[14px] w-[14px] animate-spin text-muted" strokeWidth={1.75} />
            ) : (
              <RotateCw className="h-[14px] w-[14px] text-muted" strokeWidth={1.75} />
            )}
          </button>
        ) : null}

        {hasDeployment && !isStopped && onStop ? (
          <button
            type="button"
            onClick={() => onStop(project)}
            disabled={building || Boolean(actionBusy)}
            className="icon-btn h-8 w-8 shrink-0 hover:border-danger/35 hover:text-danger"
            title="Stop container"
            aria-label={`Stop ${project.name}`}
          >
            {actionBusy === "stop" ? (
              <Loader2 className="h-[14px] w-[14px] animate-spin text-muted" strokeWidth={1.75} />
            ) : (
              <Square className="h-[14px] w-[14px] text-muted" strokeWidth={1.75} />
            )}
          </button>
        ) : null}
      </div>
    </article>
  );
}

"use client";

import { ExternalLink, Loader2, Rocket, ScrollText, Settings } from "lucide-react";
import { resolveProjectLiveUrls } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import type { Deployment, Project } from "@/lib/types";
import StatusBadge from "./status-badge";

interface ProjectCardProps {
  project: Project;
  activeDeployment: Deployment | null;
  deploying: boolean;
  selectMode: boolean;
  selected: boolean;
  onToggleSelect: (projectId: number) => void;
  onDeploy: (project: Project) => void;
  onOpenLogs: (project: Project) => void;
  onOpenSettings: (project: Project) => void;
  onSelectProject?: (project: Project) => void;
}

export default function ProjectCard({
  project,
  activeDeployment,
  deploying,
  selectMode,
  selected,
  onToggleSelect,
  onDeploy,
  onOpenLogs,
  onOpenSettings,
  onSelectProject,
}: ProjectCardProps) {
  const building = Boolean(activeDeployment) || deploying;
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
    : "not deployed";

  return (
    <article
      className={`flex flex-col justify-between rounded-lg border bg-panel p-4 transition-colors duration-150 ${
        selected
          ? "border-fg bg-raised"
          : "border-line hover:border-line-strong"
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
                className="truncate rounded text-left text-[14px] font-semibold text-fg transition-colors duration-150 hover:text-muted"
              >
                {project.name}
              </button>
            ) : (
              <h3 className="truncate text-[14px] font-semibold text-fg">
                {project.name}
              </h3>
            )}
          </div>

          <StatusBadge status={badgeStatus} />
        </div>

        <div className="mt-3 space-y-1.5">
          {primaryUrl ? (
            <a
              href={primaryUrl}
              target="_blank"
              rel="noreferrer"
              title={primaryUrl}
              className="inline-flex max-w-full items-center gap-1.5 rounded font-mono text-[12px] text-muted transition-colors duration-150 hover:text-fg"
            >
              <span className="truncate">{primaryUrl}</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0 text-dim" strokeWidth={1.75} />
            </a>
          ) : (
            <span className="block font-mono text-[12px] text-dim">
              Not deployed — run deploy to provision URL
            </span>
          )}

          <p className="truncate font-mono text-[11px] text-dim">
            {project.branch} · :{portDisplay} · {deployedDisplay}
          </p>
        </div>
      </div>

      <div className="mt-4 flex items-center gap-2 border-t border-line pt-3">
        <button
          type="button"
          onClick={() => onDeploy(project)}
          disabled={building}
          className="btn-primary h-8 flex-1 text-[12px]"
        >
          {building ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
          ) : (
            <Rocket className="h-3.5 w-3.5" strokeWidth={1.75} />
          )}
          {building ? "Building…" : "Deploy"}
        </button>

        <button
          type="button"
          onClick={() => onOpenLogs(project)}
          className="btn-secondary h-8 px-3 text-[12px]"
        >
          <ScrollText className="h-3.5 w-3.5" strokeWidth={1.75} />
          Logs
        </button>

        <button
          type="button"
          onClick={() => onOpenSettings(project)}
          className="btn-secondary h-8 px-3 text-[12px]"
        >
          <Settings className="h-3.5 w-3.5" strokeWidth={1.75} />
          Settings
        </button>
      </div>
    </article>
  );
}

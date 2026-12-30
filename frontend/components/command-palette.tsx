"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Container,
  FolderGit2,
  History,
  LayoutDashboard,
  Rocket,
  ScrollText,
  Search,
  Settings,
  Terminal,
  Trash2,
} from "lucide-react";
import { api } from "@/lib/api";
import type { Project, ViewId } from "@/lib/types";
import { Modal } from "./modal";

interface PaletteItem {
  id: string;
  group: "Actions" | "Projects" | "Navigation";
  label: string;
  detail: string;
  icon: typeof Rocket;
  keywords: string;
  run: () => void;
}

export default function CommandPalette({
  open,
  onClose,
  projects,
  onNavigate,
  onSelectProject,
  onDeployProject,
  onOpenProjectLogs,
  onOpenProjectSettings,
  onPruneDocker,
}: {
  open: boolean;
  onClose: () => void;
  projects: Project[];
  onNavigate: (view: ViewId) => void;
  onSelectProject: (project: Project) => void;
  onDeployProject: (project: Project) => void;
  onOpenProjectLogs: (project: Project) => void;
  onOpenProjectSettings: (project: Project) => void;
  onPruneDocker: () => void;
}) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [loadedProjects, setLoadedProjects] = useState<Project[]>(projects);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setLoadedProjects(projects);
  }, [projects]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIndex(0);
    if (projects.length === 0) {
      void api
        .getProjects()
        .then(setLoadedProjects)
        .catch(() => undefined);
    }
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [open, projects.length]);

  const items = useMemo<PaletteItem[]>(() => {
    const out: PaletteItem[] = [];

    for (const p of loadedProjects) {
      out.push({
        id: `project-open-${p.id}`,
        group: "Projects",
        label: p.name,
        detail: `${p.branch} · ${p.customDomain || p.publicUrl || `:${p.containerPort}`}`,
        icon: FolderGit2,
        keywords: `${p.name} ${p.repoUrl} ${p.branch} ${p.customDomain || ""} open view`,
        run: () => onSelectProject(p),
      });
      out.push({
        id: `project-deploy-${p.id}`,
        group: "Actions",
        label: `Deploy ${p.name}`,
        detail: `Trigger build on branch ${p.branch}`,
        icon: Rocket,
        keywords: `deploy build ${p.name} ${p.branch}`,
        run: () => onDeployProject(p),
      });
      out.push({
        id: `project-logs-${p.id}`,
        group: "Actions",
        label: `Logs · ${p.name}`,
        detail: "Open build and runtime terminal logs",
        icon: ScrollText,
        keywords: `logs build runtime console ${p.name}`,
        run: () => onOpenProjectLogs(p),
      });
      out.push({
        id: `project-settings-${p.id}`,
        group: "Actions",
        label: `Settings · ${p.name}`,
        detail: "Domain, Env Vars, Volumes, Webhooks",
        icon: Settings,
        keywords: `settings domain env volumes webhook ${p.name}`,
        run: () => onOpenProjectSettings(p),
      });
    }

    out.push(
      {
        id: "nav-projects",
        group: "Navigation",
        label: "Go to Projects",
        detail: "View all connected repositories",
        icon: FolderGit2,
        keywords: "projects home list",
        run: () => onNavigate("projects"),
      },
      {
        id: "nav-dashboard",
        group: "Navigation",
        label: "Go to Overview",
        detail: "Host CPU, memory, disk and pipeline feed",
        icon: LayoutDashboard,
        keywords: "overview dashboard telemetry",
        run: () => onNavigate("dashboard"),
      },
      {
        id: "nav-deployments",
        group: "Navigation",
        label: "Go to Deployments",
        detail: "Build history and rollbacks",
        icon: History,
        keywords: "deployments history rollback",
        run: () => onNavigate("history"),
      },
      {
        id: "nav-containers",
        group: "Navigation",
        label: "Go to Containers",
        detail: "Inspect running Docker workloads",
        icon: Container,
        keywords: "containers docker",
        run: () => onNavigate("containers"),
      },
      {
        id: "nav-settings",
        group: "Navigation",
        label: "Go to Settings",
        detail: "Server configuration, notifications & prune",
        icon: Terminal,
        keywords: "settings notifications config",
        run: () => onNavigate("settings"),
      },
      {
        id: "action-prune",
        group: "Actions",
        label: "Prune Docker Images & Build Cache",
        detail: "Reclaim disk space with docker image & builder prune",
        icon: Trash2,
        keywords: "prune docker disk cleanup",
        run: () => onPruneDocker(),
      },
    );

    const q = query.trim().toLowerCase();
    if (!q) return out.slice(0, 14);

    return out
      .filter((item) =>
        `${item.label} ${item.detail} ${item.keywords}`.toLowerCase().includes(q),
      )
      .slice(0, 16);
  }, [
    loadedProjects,
    query,
    onNavigate,
    onSelectProject,
    onDeployProject,
    onOpenProjectLogs,
    onOpenProjectSettings,
    onPruneDocker,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const execute = (item: PaletteItem) => {
    onClose();
    item.run();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      labelledBy="command-palette-label"
      className="max-w-[560px] overflow-hidden rounded-lg border border-line bg-panel shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]"
    >
      <div
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActiveIndex((prev) => (items.length === 0 ? 0 : (prev + 1) % items.length));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActiveIndex((prev) =>
              items.length === 0 ? 0 : (prev - 1 + items.length) % items.length,
            );
          } else if (e.key === "Enter" && items[activeIndex]) {
            e.preventDefault();
            execute(items[activeIndex]);
          }
        }}
      >
        <div className="flex items-center gap-2.5 border-b border-line bg-chrome px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-dim" strokeWidth={1.75} />
          <input
            ref={inputRef}
            id="command-palette-label"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to project, deploy, open logs, or settings..."
            aria-label="Command palette search"
            autoFocus
            autoComplete="off"
            spellCheck={false}
            className="h-6 min-w-0 flex-1 bg-transparent text-[13px] text-fg placeholder:text-dim focus:outline-none"
          />
          <kbd className="rounded border border-line bg-raised px-1.5 py-0.5 font-mono text-[10px] text-dim">
            ESC
          </kbd>
        </div>

        <div className="max-h-[360px] overflow-y-auto p-1.5">
          {items.length === 0 ? (
            <p className="px-3 py-8 text-center text-[12px] text-dim">
              No matching projects or commands.
            </p>
          ) : (
            items.map((item, idx) => {
              const Icon = item.icon;
              const active = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => execute(item)}
                  className={`flex w-full items-center gap-3 rounded-md px-3 py-2 text-left transition-colors duration-100 ${
                    active ? "bg-raised text-fg" : "text-muted hover:bg-raised/60 hover:text-fg"
                  }`}
                >
                  <Icon
                    className={`h-[15px] w-[15px] shrink-0 ${active ? "text-fg" : "text-dim"}`}
                    strokeWidth={1.75}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[12.5px] font-medium">{item.label}</p>
                    <p className="truncate font-mono text-[11px] text-dim">{item.detail}</p>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] text-dim">{item.group}</span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </Modal>
  );
}

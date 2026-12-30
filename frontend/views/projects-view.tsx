"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckSquare,
  GitBranch,
  Loader2,
  Plus,
  RefreshCw,
  Rocket,
  Search,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import type { Deployment, Project } from "@/lib/types";
import AddProjectModal from "@/components/add-project-modal";
import DockerfileGuide from "@/components/dockerfile-guide";
import EmptyState from "@/components/empty-state";
import { Modal } from "@/components/modal";
import ProjectCard from "@/components/project-card";
import ProjectSettingsModal from "@/components/project-settings-modal";
import { useSocket } from "@/components/socket-provider";
import { useToast } from "@/components/toast-provider";

export default function ProjectsView({
  onOpenLogs,
  onSelectProject,
  searchQuery,
  onSearchChange,
}: {
  onOpenLogs: (deployment: Deployment) => void;
  onSelectProject?: (project: Project) => void;
  searchQuery?: string;
  onSearchChange?: (value: string) => void;
}) {
  const { socket } = useSocket();
  const { pushToast } = useToast();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [localSearch, setLocalSearch] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [settingsProject, setSettingsProject] = useState<Project | null>(null);
  const [pendingDeploy, setPendingDeploy] = useState<Project | null>(null);
  const [deployingId, setDeployingId] = useState<number | null>(null);
  const [containerAction, setContainerAction] = useState<{
    projectId: number;
    action: "restart" | "stop";
  } | null>(null);
  const [activeByProject, setActiveByProject] = useState<Record<number, Deployment>>({});
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const selectAllRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef(true);

  const search = searchQuery !== undefined ? searchQuery : localSearch;
  const setSearch = onSearchChange ?? setLocalSearch;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadProjects = useCallback(async (showSpinner = false) => {
    if (showSpinner) setRefreshing(true);
    try {
      const [projectsResponse, deployments] = await Promise.all([
        api.getProjects(),
        api.getDeployments(100),
      ]);
      if (!mountedRef.current) return;

      setProjects(projectsResponse);
      setSelectedIds((prev) =>
        prev.filter((id) => projectsResponse.some((item) => item.id === id)),
      );
      setError(null);

      const active: Record<number, Deployment> = {};
      for (const deployment of deployments) {
        if (deployment.status === "queued" || deployment.status === "running") {
          active[deployment.projectId] = deployment;
        }
      }
      setActiveByProject(active);
    } catch (loadError) {
      if (!mountedRef.current) return;
      setError(loadError instanceof Error ? loadError.message : "Could not load projects.");
    } finally {
      if (mountedRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const ghState = params.get("github");
    const ghError = params.get("github_error");
    if (ghState === "connected") {
      setAddOpen(true);
      pushToast({
        type: "success",
        title: "GitHub account connected",
        message: "Select a repository from your GitHub account to import.",
      });
      params.delete("github");
      const nextSearch = params.toString();
      window.history.replaceState(
        {},
        "",
        `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}`,
      );
    } else if (ghError) {
      pushToast({
        type: "error",
        title: "GitHub connection failed",
        message: ghError,
      });
      params.delete("github_error");
      const nextSearch = params.toString();
      window.history.replaceState(
        {},
        "",
        `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}`,
      );
    }
  }, [pushToast]);

  useEffect(() => {
    if (!socket) return;

    const onDeploymentUpdate = (deployment: Deployment) => {
      if (deployment.status === "queued" || deployment.status === "running") {
        setActiveByProject((current) => ({ ...current, [deployment.projectId]: deployment }));
        return;
      }

      setActiveByProject((current) => {
        if (!current[deployment.projectId]) return current;
        const next = { ...current };
        delete next[deployment.projectId];
        return next;
      });
      void loadProjects();
    };

    socket.on("deployment:update", onDeploymentUpdate);
    return () => {
      socket.off("deployment:update", onDeploymentUpdate);
    };
  }, [socket, loadProjects]);

  const deploy = async (project: Project) => {
    if (deployingId || activeByProject[project.id]) return;

    setDeployingId(project.id);
    try {
      const response = await api.deployProject(project.id);
      if (!mountedRef.current) return;

      setActiveByProject((current) => ({ ...current, [project.id]: response.deployment }));
      pushToast({
        type: "info",
        title: "Deployment Triggered",
        message: `${project.name} deployment #${response.deployment.id} queued.`,
      });
      onOpenLogs(response.deployment);
    } catch (deployError) {
      if (!mountedRef.current) return;
      pushToast({
        type: "error",
        title: "Deployment could not start",
        message: deployError instanceof Error ? deployError.message : "Unexpected error.",
      });
    } finally {
      if (mountedRef.current) setDeployingId(null);
    }
  };

  const openLogsForProject = async (project: Project) => {
    const active = activeByProject[project.id];
    if (active) {
      onOpenLogs(active);
      return;
    }

    try {
      const list = await api.getProjectDeployments(project.id, 1);
      if (list.length > 0) {
        onOpenLogs(list[0]);
      } else {
        pushToast({
          type: "info",
          title: "No deployments yet",
          message: `Deploy ${project.name} first to view build and runtime logs.`,
        });
      }
    } catch (err) {
      pushToast({
        type: "error",
        title: "Could not load logs",
        message: err instanceof Error ? err.message : "Unexpected error.",
      });
    }
  };

  const closeAddModal = useCallback(() => setAddOpen(false), []);
  const closeDeployModal = useCallback(() => setPendingDeploy(null), []);

  const requestDeploy = useCallback(
    (project: Project) => {
      if (deployingId || activeByProject[project.id]) return;
      setPendingDeploy(project);
    },
    [activeByProject, deployingId],
  );

  const confirmDeploy = async () => {
    if (!pendingDeploy) return;
    const project = pendingDeploy;
    setPendingDeploy(null);
    await deploy(project);
  };

  const handleRestartProject = useCallback(
    async (project: Project) => {
      if (containerAction || activeByProject[project.id]) return;
      setContainerAction({ projectId: project.id, action: "restart" });
      try {
        const res = await api.restartProject(project.id);
        if (!mountedRef.current) return;
        pushToast({
          type: "success",
          title: `${project.name} restarted`,
          message: res.message,
        });
        await loadProjects();
      } catch (err) {
        if (!mountedRef.current) return;
        pushToast({
          type: "error",
          title: "Restart failed",
          message: err instanceof Error ? err.message : "Could not restart container.",
        });
      } finally {
        if (mountedRef.current) setContainerAction(null);
      }
    },
    [activeByProject, containerAction, loadProjects, pushToast],
  );

  const handleStopProject = useCallback(
    async (project: Project) => {
      if (containerAction || activeByProject[project.id]) return;
      setContainerAction({ projectId: project.id, action: "stop" });
      try {
        const res = await api.stopProject(project.id);
        if (!mountedRef.current) return;
        pushToast({
          type: "info",
          title: `${project.name} stopped`,
          message: res.message,
        });
        await loadProjects();
      } catch (err) {
        if (!mountedRef.current) return;
        pushToast({
          type: "error",
          title: "Stop failed",
          message: err instanceof Error ? err.message : "Could not stop container.",
        });
      } finally {
        if (mountedRef.current) setContainerAction(null);
      }
    },
    [activeByProject, containerAction, loadProjects, pushToast],
  );

  const handleProjectCreated = useCallback((project: Project) => {
    setProjects((current) => [project, ...current]);
    setError(null);
  }, []);

  const filteredProjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter((p) =>
      [p.name, p.repoUrl, p.branch, p.customDomain || "", p.publicUrl || "", p.slug]
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
  }, [projects, search]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const allSelected = projects.length > 0 && selectedIds.length === projects.length;
  const someSelected = selectedIds.length > 0 && selectedIds.length < projects.length;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someSelected;
    }
  }, [someSelected]);

  const toggleSelectMode = () => {
    setSelectMode((prev) => {
      if (prev) setSelectedIds([]);
      return !prev;
    });
  };

  const toggleSelectProject = useCallback((projectId: number) => {
    setSelectedIds((prev) =>
      prev.includes(projectId) ? prev.filter((id) => id !== projectId) : [...prev, projectId],
    );
  }, []);

  const toggleSelectAll = useCallback(() => {
    setSelectedIds((prev) =>
      projects.length > 0 && prev.length === projects.length ? [] : projects.map((p) => p.id),
    );
  }, [projects]);

  const selectedProjects = useMemo(
    () => projects.filter((p) => selectedSet.has(p.id)),
    [projects, selectedSet],
  );

  const confirmBulkDelete = async () => {
    if (selectedIds.length === 0 || bulkDeleting) return;
    setBulkDeleting(true);
    try {
      const res = await api.bulkDeleteProjects(selectedIds);
      if (!mountedRef.current) return;

      const deletedCount = res.deleted.length;
      const failedCount = res.failed.length;
      if (deletedCount > 0 && failedCount === 0) {
        pushToast({
          type: "success",
          title: "Projects deleted",
          message: `Removed ${deletedCount} project${deletedCount === 1 ? "" : "s"}, containers, and Caddy routes.`,
        });
      } else if (deletedCount > 0 && failedCount > 0) {
        pushToast({
          type: "error",
          title: "Partial bulk delete",
          message: `Deleted ${deletedCount} project(s); ${failedCount} failed (${res.failed[0]?.error || "error"}).`,
        });
      } else {
        pushToast({
          type: "error",
          title: "Bulk delete failed",
          message: res.failed[0]?.error || "Could not delete selected projects.",
        });
      }

      setSelectedIds([]);
      setSelectMode(false);
      setBulkDeleteOpen(false);
      await loadProjects();
    } catch (bulkErr) {
      if (!mountedRef.current) return;
      pushToast({
        type: "error",
        title: "Bulk delete failed",
        message: bulkErr instanceof Error ? bulkErr.message : "Unexpected error.",
      });
    } finally {
      if (mountedRef.current) setBulkDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-[22px] font-semibold tracking-tight text-fg">Projects</h1>
            {!loading ? (
              <span className="rounded-md border border-line bg-panel px-2 py-0.5 font-mono text-[11px] tabular-nums text-muted">
                {projects.length}
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-[12.5px] text-dim">
            Git repositories built into containers with automated HTTPS routing and webhook deploys.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 md:hidden">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-dim"
              strokeWidth={1.75}
            />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search projects..."
              aria-label="Search projects"
              className="input-field h-8 pl-8 text-[12px]"
              autoComplete="off"
              spellCheck={false}
            />
          </div>

          {projects.length > 0 ? (
            <button
              type="button"
              onClick={toggleSelectMode}
              className={`btn-secondary h-8 px-3 text-[12px] ${
                selectMode ? "border-[#fafafa] text-fg" : ""
              }`}
            >
              <CheckSquare className="h-[15px] w-[15px]" strokeWidth={1.75} />
              {selectMode ? "Done" : "Select"}
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => void loadProjects(true)}
            disabled={refreshing || loading}
            className="btn-secondary h-8 px-3 text-[12px]"
          >
            <RefreshCw
              className={`h-[15px] w-[15px] ${refreshing ? "animate-spin" : ""}`}
              strokeWidth={1.75}
            />
            Refresh
          </button>

          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="btn-primary h-8 px-3 text-[12px]"
          >
            <Plus className="h-[15px] w-[15px]" strokeWidth={1.75} />
            New Project
          </button>
        </div>
      </div>

      {selectMode && projects.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-panel px-4 py-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
          <label className="flex cursor-pointer items-center gap-2.5 text-[12px] text-fg">
            <input
              ref={selectAllRef}
              type="checkbox"
              checked={allSelected}
              onChange={toggleSelectAll}
              className="h-4 w-4 cursor-pointer rounded border border-line bg-raised accent-[#fafafa]"
            />
            <span>Select all</span>
            <span className="font-mono text-[11px] tabular-nums text-dim">
              ({selectedIds.length}/{projects.length})
            </span>
          </label>

          <button
            type="button"
            onClick={toggleSelectMode}
            className="btn-ghost h-7 px-2 text-[11.5px]"
          >
            Exit selection
          </button>
        </div>
      ) : null}

      {error ? (
        <div className="flex items-center gap-2 rounded-lg border border-danger/25 bg-danger/[0.05] px-4 py-2.5">
          <TriangleAlert className="h-4 w-4 shrink-0 text-danger" strokeWidth={1.75} />
          <p className="min-w-0 flex-1 text-[12px] text-danger/90">{error}</p>
          <button
            type="button"
            onClick={() => void loadProjects(true)}
            className="shrink-0 text-[11.5px] font-medium text-danger hover:underline"
          >
            Retry
          </button>
        </div>
      ) : null}

      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="space-y-3.5 rounded-lg border border-line bg-panel p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
            >
              <div className="flex items-center justify-between">
                <div className="skeleton h-4 w-32" />
                <div className="skeleton h-5 w-14" />
              </div>
              <div className="skeleton h-3.5 w-48 max-w-full" />
              <div className="flex gap-1.5">
                <div className="skeleton h-5 w-16" />
                <div className="skeleton h-5 w-14" />
                <div className="skeleton h-5 w-12" />
              </div>
              <div className="flex gap-2 border-t border-line pt-3.5">
                <div className="skeleton h-8 flex-1" />
                <div className="skeleton h-8 w-16" />
                <div className="skeleton h-8 w-20" />
              </div>
            </div>
          ))}
        </div>
      ) : projects.length === 0 ? (
        <EmptyState
          icon={GitBranch}
          title="No projects connected"
          description="Connect a GitHub repository or paste a repository URL. DeployeDeck auto-detects the stack, builds the container, and provisions HTTPS routing."
          action={
            <button type="button" onClick={() => setAddOpen(true)} className="btn-primary h-8 px-3.5">
              <Plus className="h-[15px] w-[15px]" strokeWidth={1.75} />
              New Project
            </button>
          }
          className="py-20"
        />
      ) : filteredProjects.length === 0 ? (
        <div className="rounded-lg border border-line bg-panel px-6 py-12 text-center text-[12.5px] text-dim shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
          No projects match &ldquo;{search}&rdquo;.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredProjects.map((project) => (
            <ProjectCard
              key={project.id}
              project={project}
              activeDeployment={activeByProject[project.id] ?? null}
              deploying={deployingId === project.id}
              actionBusy={
                containerAction?.projectId === project.id ? containerAction.action : null
              }
              selectMode={selectMode}
              selected={selectedSet.has(project.id)}
              onToggleSelect={toggleSelectProject}
              onDeploy={requestDeploy}
              onRestart={(target) => void handleRestartProject(target)}
              onStop={(target) => void handleStopProject(target)}
              onOpenLogs={(target) => void openLogsForProject(target)}
              onOpenSettings={setSettingsProject}
              onSelectProject={onSelectProject}
            />
          ))}
        </div>
      )}

      {selectMode && selectedIds.length > 0 ? (
        <div className="fixed bottom-6 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-lg border border-line-strong bg-panel px-4 py-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
          <span className="font-mono text-[12px] font-medium tabular-nums text-fg">
            {selectedIds.length} selected
          </span>
          <span className="h-4 w-px bg-line" />
          <button
            type="button"
            onClick={() => setSelectedIds([])}
            className="btn-ghost h-7 px-2 text-[11.5px]"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={() => setBulkDeleteOpen(true)}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-danger/35 bg-danger/15 px-3 text-[11.5px] font-medium text-danger transition-colors duration-150 hover:bg-danger/25"
          >
            <Trash2 className="h-[14px] w-[14px]" strokeWidth={1.75} />
            Delete Selected ({selectedIds.length})
          </button>
        </div>
      ) : null}

      <AddProjectModal
        open={addOpen}
        onClose={closeAddModal}
        onCreated={handleProjectCreated}
      />

      <ProjectSettingsModal
        project={settingsProject}
        onClose={() => setSettingsProject(null)}
        onUpdated={(updated) => {
          setProjects((current) => current.map((p) => (p.id === updated.id ? updated : p)));
          setSettingsProject(updated);
        }}
        onDeleted={(deletedId) => {
          setProjects((current) => current.filter((p) => p.id !== deletedId));
          setSelectedIds((current) => current.filter((id) => id !== deletedId));
        }}
        onOpenFullDetails={onSelectProject}
      />

      <Modal
        open={bulkDeleteOpen}
        onClose={() => !bulkDeleting && setBulkDeleteOpen(false)}
        labelledBy="bulk-delete-projects-title"
        className="max-w-[460px] overflow-hidden rounded-lg border border-danger/30 bg-panel shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
      >
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div>
            <h2 id="bulk-delete-projects-title" className="text-[14px] font-semibold tracking-tight text-fg">
              Delete {selectedIds.length} project{selectedIds.length === 1 ? "" : "s"}?
            </h2>
            <p className="mt-1 text-[11.5px] text-dim">
              Their running Docker containers, workspace folders, deployments, environment
              variables, and Caddy subdomains will be permanently removed.
            </p>
          </div>
          <button
            type="button"
            disabled={bulkDeleting}
            onClick={() => setBulkDeleteOpen(false)}
            className="icon-btn h-7 w-7 shrink-0"
            aria-label="Close"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>

        {selectedProjects.length > 0 ? (
          <div className="px-5 py-3.5">
            <ul className="max-h-36 space-y-1 overflow-y-auto rounded-md border border-line bg-canvas p-2.5 font-mono text-[11px] text-muted">
              {selectedProjects.slice(0, 8).map((p) => (
                <li key={p.id} className="truncate">
                  {p.name}
                </li>
              ))}
              {selectedProjects.length > 8 ? (
                <li className="text-dim">+ {selectedProjects.length - 8} more</li>
              ) : null}
            </ul>
          </div>
        ) : null}

        <div className="flex flex-col-reverse gap-2 border-t border-line bg-chrome px-5 py-3.5 sm:flex-row sm:items-center sm:justify-end">
          <button
            type="button"
            disabled={bulkDeleting}
            onClick={() => setBulkDeleteOpen(false)}
            className="btn-secondary"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={bulkDeleting || selectedIds.length === 0}
            onClick={() => void confirmBulkDelete()}
            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-danger/40 bg-danger/20 px-3.5 text-[12px] font-medium text-danger transition-colors duration-150 hover:bg-danger/30 disabled:opacity-50"
          >
            {bulkDeleting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                Deleting…
              </>
            ) : (
              <>
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                Delete {selectedIds.length} project{selectedIds.length === 1 ? "" : "s"}
              </>
            )}
          </button>
        </div>
      </Modal>

      <Modal
        open={pendingDeploy !== null}
        onClose={closeDeployModal}
        labelledBy="predeploy-dockerfile-title"
        className="max-w-[520px] overflow-hidden rounded-lg border border-line bg-panel shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
      >
        {pendingDeploy ? (
          <div>
            <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
              <div className="min-w-0">
                <h2 id="predeploy-dockerfile-title" className="truncate text-[14px] font-semibold tracking-tight text-fg">
                  Deploy {pendingDeploy.name}
                </h2>
                <p className="mt-0.5 truncate font-mono text-[11.5px] text-dim">
                  {pendingDeploy.branch}
                </p>
              </div>
              <button
                type="button"
                onClick={closeDeployModal}
                className="icon-btn h-7 w-7 shrink-0"
                aria-label="Close"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </div>

            <div className="px-5 py-4">
              <DockerfileGuide />
            </div>

            <div className="flex flex-col-reverse gap-2 border-t border-line bg-chrome px-5 py-3.5 sm:flex-row sm:items-center sm:justify-end">
              <button type="button" onClick={closeDeployModal} className="btn-secondary">
                Cancel
              </button>
              <button type="button" onClick={() => void confirmDeploy()} className="btn-primary">
                <Rocket className="h-[15px] w-[15px]" strokeWidth={1.75} />
                Deploy now
              </button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

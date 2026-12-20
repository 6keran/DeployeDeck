"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckSquare,
  GitBranch,
  Loader2,
  Plus,
  Rocket,
  Search,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import type { Deployment, Project } from "@/lib/types";
import AddProjectModal from "@/components/add-project-modal";
import EmptyState from "@/components/empty-state";
import { Modal } from "@/components/modal";
import ProjectCard from "@/components/project-card";
import ProjectSettingsModal from "@/components/project-settings-modal";
import { useSocket } from "@/components/socket-provider";
import { useToast } from "@/components/toast-provider";

export default function ProjectsView({
  onOpenLogs,
  onSelectProject,
}: {
  onOpenLogs: (deployment: Deployment) => void;
  onSelectProject?: (project: Project) => void;
}) {
  const { socket } = useSocket();
  const { pushToast } = useToast();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [settingsProject, setSettingsProject] = useState<Project | null>(null);
  const [deployingId, setDeployingId] = useState<number | null>(null);
  const [activeByProject, setActiveByProject] = useState<Record<number, Deployment>>({});
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const selectAllRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadProjects = useCallback(async () => {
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
      if (mountedRef.current) setLoading(false);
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

  const filteredProjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.customDomain || "").toLowerCase().includes(q) ||
        (p.publicUrl || "").toLowerCase().includes(q),
    );
  }, [projects, search]);

  const deploy = async (project: Project) => {
    if (deployingId || activeByProject[project.id]) return;

    setDeployingId(project.id);
    try {
      const response = await api.deployProject(project.id);
      if (!mountedRef.current) return;

      setActiveByProject((current) => ({ ...current, [project.id]: response.deployment }));
      pushToast({
        type: "info",
        title: "Deployment started",
        message: `${project.name} #${response.deployment.id} is building.`,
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
      const deps = await api.getProjectDeployments(project.id, 1);
      if (deps[0]) {
        onOpenLogs(deps[0]);
      } else {
        pushToast({
          type: "info",
          title: "No deployments yet",
          message: `Click Deploy on ${project.name} to view build and runtime logs.`,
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

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const allSelected = projects.length > 0 && selectedIds.length === projects.length;
  const someSelected = selectedIds.length > 0 && selectedIds.length < projects.length;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someSelected;
    }
  }, [someSelected]);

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

  const toggleSelectMode = () => {
    setSelectMode((cur) => {
      if (cur) setSelectedIds([]);
      return !cur;
    });
  };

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
      } else {
        pushToast({
          type: "error",
          title: deletedCount > 0 ? "Partial bulk delete" : "Bulk delete failed",
          message: `Deleted ${deletedCount}; ${failedCount} failed (${res.failed[0]?.error || "error"}).`,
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
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[20px] font-semibold tracking-[-0.025em] text-fg">Projects</h1>
          <p className="mt-0.5 text-[12px] text-dim">
            {loading ? "Loading projects…" : `${projects.length} project${projects.length === 1 ? "" : "s"}`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 sm:w-64 sm:flex-initial">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-dim"
              strokeWidth={1.5}
            />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search projects"
              aria-label="Search projects"
              className="input-field h-9 pl-9 text-[13px]"
              autoComplete="off"
              spellCheck={false}
            />
          </div>

          {projects.length > 0 ? (
            <button
              type="button"
              onClick={toggleSelectMode}
              className={`btn-secondary h-9 px-3 text-[12px] ${
                selectMode ? "border-accent/40 text-accent" : ""
              }`}
            >
              <CheckSquare className="h-4 w-4" strokeWidth={1.5} />
              {selectMode ? "Done" : "Select"}
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="btn-primary h-9 px-3.5 text-[12px]"
          >
            <Plus className="h-4 w-4" strokeWidth={1.5} />
            New Project
          </button>
        </div>
      </div>

      {selectMode ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-panel px-4 py-2.5">
          <label className="flex cursor-pointer items-center gap-2.5 text-[12px] text-fg">
            <input
              ref={selectAllRef}
              type="checkbox"
              checked={allSelected}
              onChange={toggleSelectAll}
              className="h-4 w-4 cursor-pointer rounded border border-line bg-[#0a0b0d] accent-accent"
            />
            <span>Select All</span>
            <span className="font-mono text-[11px] text-dim">
              ({selectedIds.length} of {projects.length} selected)
            </span>
          </label>

          <div className="flex items-center gap-2">
            {selectedIds.length > 0 ? (
              <button
                type="button"
                onClick={() => setBulkDeleteOpen(true)}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-danger/35 bg-danger/15 px-3 text-[11.5px] font-medium text-danger transition hover:bg-danger/25"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Selected ({selectedIds.length})
              </button>
            ) : null}
            <button type="button" onClick={toggleSelectMode} className="btn-ghost h-8 px-2.5 text-[11.5px]">
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {error ? (
        <div className="flex items-center gap-2 rounded-lg border border-danger/20 bg-danger/[0.05] px-4 py-2.5">
          <TriangleAlert className="h-3.5 w-3.5 shrink-0 text-danger" />
          <p className="min-w-0 flex-1 text-[12px] text-danger/90">{error}</p>
          <button
            type="button"
            onClick={() => void loadProjects()}
            className="shrink-0 text-[11px] font-medium text-danger hover:underline"
          >
            Retry
          </button>
        </div>
      ) : null}

      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="space-y-4 rounded-xl border border-line bg-panel p-5">
              <div className="flex items-center justify-between">
                <div className="skeleton h-4 w-32" />
                <div className="skeleton h-5 w-16 rounded-full" />
              </div>
              <div className="skeleton h-3.5 w-52 max-w-full" />
              <div className="flex gap-2 pt-3">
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
          title="No projects yet"
          description="Create your first project from any GitHub repository. DeployeDeck detects the stack, builds the container, and provisions a live HTTPS URL."
          action={
            <button type="button" onClick={() => setAddOpen(true)} className="btn-primary h-9 px-4">
              <Rocket className="h-3.5 w-3.5" />
              + New Project
            </button>
          }
          className="py-24"
        />
      ) : filteredProjects.length === 0 ? (
        <div className="rounded-xl border border-line bg-panel px-6 py-12 text-center text-[12.5px] text-dim">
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
              selectMode={selectMode}
              selected={selectedSet.has(project.id)}
              onToggleSelect={toggleSelectProject}
              onDeploy={(target) => void deploy(target)}
              onOpenLogs={(target) => void openLogsForProject(target)}
              onOpenSettings={setSettingsProject}
              onSelectProject={onSelectProject}
            />
          ))}
        </div>
      )}

      <AddProjectModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onCreated={(project, initialDeployment) => {
          setProjects((current) => [project, ...current]);
          setError(null);
          if (initialDeployment) {
            setActiveByProject((current) => ({ ...current, [project.id]: initialDeployment }));
            onOpenLogs(initialDeployment);
          }
        }}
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
        className="max-w-[460px] overflow-hidden rounded-xl border border-danger/30 bg-[#0c0d10] shadow-[0_30px_100px_rgba(0,0,0,0.75)]"
      >
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div>
            <h2 id="bulk-delete-projects-title" className="text-[14px] font-medium text-fg">
              Delete {selectedIds.length} project{selectedIds.length === 1 ? "" : "s"}?
            </h2>
            <p className="mt-1 text-[11.5px] text-dim">
              Running containers, workspace folders, deployments, environment variables, and Caddy
              subdomains will be permanently removed.
            </p>
          </div>
          <button
            type="button"
            disabled={bulkDeleting}
            onClick={() => setBulkDeleteOpen(false)}
            className="icon-btn h-7 w-7 shrink-0"
            aria-label="Close"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {selectedProjects.length > 0 ? (
          <div className="px-5 py-3.5">
            <ul className="max-h-36 space-y-1 overflow-y-auto rounded-md border border-line bg-[#08090c] p-2.5 font-mono text-[11px] text-muted">
              {selectedProjects.slice(0, 8).map((p) => (
                <li key={p.id} className="truncate">
                  • {p.name}
                </li>
              ))}
              {selectedProjects.length > 8 ? (
                <li className="text-dim">+ {selectedProjects.length - 8} more</li>
              ) : null}
            </ul>
          </div>
        ) : null}

        <div className="flex flex-col-reverse gap-2 border-t border-line bg-white/[0.012] px-5 py-3.5 sm:flex-row sm:items-center sm:justify-end">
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
            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-danger/40 bg-danger/20 px-3.5 text-[11.5px] font-medium text-danger transition hover:bg-danger/30 disabled:opacity-50"
          >
            {bulkDeleting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Deleting…
              </>
            ) : (
              <>
                <Trash2 className="h-3.5 w-3.5" />
                Delete {selectedIds.length} project{selectedIds.length === 1 ? "" : "s"}
              </>
            )}
          </button>
        </div>
      </Modal>
    </div>
  );
}

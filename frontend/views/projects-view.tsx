"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FolderGit2, GitBranch, Plus, RefreshCw, Rocket, TriangleAlert, X } from "lucide-react";
import { api } from "@/lib/api";
import type { Deployment, Project } from "@/lib/types";
import ProjectRow from "@/components/project-row";
import AddProjectModal from "@/components/add-project-modal";
import DockerfileGuide from "@/components/dockerfile-guide";
import { Modal } from "@/components/modal";
import EmptyState from "@/components/empty-state";
import PageHeader from "@/components/page-header";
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
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [pendingDeploy, setPendingDeploy] = useState<Project | null>(null);
  const [deployingId, setDeployingId] = useState<number | null>(null);
  const [activeByProject, setActiveByProject] = useState<Record<number, Deployment>>({});
  const mountedRef = useRef(true);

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
        title: "Deployment queued",
        message: `${project.name} deployment #${response.deployment.id} is starting.`,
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

  const removeProject = async (project: Project): Promise<void> => {
    try {
      await api.deleteProject(project.id);
      if (!mountedRef.current) return;
      setProjects((current) => current.filter((item) => item.id !== project.id));
      setActiveByProject((current) => {
        const next = { ...current };
        delete next[project.id];
        return next;
      });
      pushToast({
        type: "success",
        title: "Project deleted",
        message: `${project.name} and its container were removed.`,
      });
    } catch (deleteError) {
      if (!mountedRef.current) return;
      pushToast({
        type: "error",
        title: "Could not delete project",
        message: deleteError instanceof Error ? deleteError.message : "Unexpected error.",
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

  const handleProjectCreated = useCallback((project: Project) => {
    setProjects((current) => [project, ...current]);
    setError(null);
  }, []);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Projects"
        description="GitHub repositories connected to this deployment console."
        meta={
          !loading ? (
            <span className="rounded-full border border-line bg-panel px-2 py-0.5 font-mono text-[10px] text-dim">
              {projects.length}
            </span>
          ) : undefined
        }
        actions={
          <>
            <button
              type="button"
              onClick={() => void loadProjects(true)}
              disabled={refreshing || loading}
              className="btn-secondary"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
              Refresh
            </button>
            <button type="button" onClick={() => setAddOpen(true)} className="btn-primary">
              <Plus className="h-3.5 w-3.5" />
              Connect repository
            </button>
          </>
        }
      />

      {error ? (
        <div className="flex items-center gap-2 rounded-lg border border-danger/20 bg-danger/[0.05] px-4 py-2.5">
          <TriangleAlert className="h-3.5 w-3.5 shrink-0 text-danger" />
          <p className="min-w-0 flex-1 text-[11.5px] text-danger/90">{error}</p>
          <button
            type="button"
            onClick={() => void loadProjects(true)}
            className="shrink-0 text-[10.5px] font-medium text-danger hover:text-[#fca5a5]"
          >
            Retry
          </button>
        </div>
      ) : null}

      {loading ? (
        <div className="overflow-hidden rounded-lg border border-line bg-panel">
          {[0, 1, 2].map((row) => (
            <div
              key={row}
              className="flex items-center gap-4 border-b border-line px-4 py-4 last:border-b-0"
            >
              <div className="skeleton h-9 w-9" />
              <div className="flex-1 space-y-2">
                <div className="skeleton h-3 w-32" />
                <div className="skeleton h-2.5 w-52 max-w-full" />
              </div>
              <div className="skeleton h-5 w-20" />
              <div className="hidden flex-1 space-y-1.5 xl:block">
                <div className="skeleton h-2.5 w-48 max-w-full" />
                <div className="skeleton h-2 w-36" />
              </div>
              <div className="skeleton h-7 w-16" />
            </div>
          ))}
        </div>
      ) : projects.length === 0 ? (
        <EmptyState
          icon={GitBranch}
          title="No repositories connected"
          description="Connect a GitHub repository with a Dockerfile at its root. DeployDeck clones it, builds an image and starts the container."
          action={
            <button type="button" onClick={() => setAddOpen(true)} className="btn-primary">
              <Rocket className="h-3.5 w-3.5" />
              Connect your first repository
            </button>
          }
          className="py-20"
        />
      ) : (
        <section className="overflow-hidden rounded-lg border border-line bg-panel">
          <div className="hidden grid-cols-[minmax(240px,1.3fr)_150px_minmax(200px,1fr)_240px] items-center gap-5 border-b border-line bg-white/[0.015] px-4 py-2.5 xl:grid">
            <span className="table-heading">Repository</span>
            <span className="table-heading">Status</span>
            <span className="table-heading">Latest commit</span>
            <span className="table-heading text-right">Actions</span>
          </div>

          {projects.map((project) => (
            <ProjectRow
              key={project.id}
              project={project}
              activeDeployment={activeByProject[project.id] ?? null}
              deploying={deployingId === project.id}
              onDeploy={requestDeploy}
              onDelete={removeProject}
              onOpenLogs={onOpenLogs}
              onSelectProject={onSelectProject}
            />
          ))}
        </section>
      )}

      {projects.length > 0 ? (
        <p className="flex items-center gap-1.5 text-[10.5px] text-dim">
          <FolderGit2 className="h-3 w-3" />
          Expand a repository to inspect commits and build configuration.
        </p>
      ) : null}

      <AddProjectModal
        open={addOpen}
        onClose={closeAddModal}
        onCreated={handleProjectCreated}
      />

      <Modal
        open={pendingDeploy !== null}
        onClose={closeDeployModal}
        labelledBy="predeploy-dockerfile-title"
        className="max-w-[520px] overflow-hidden rounded-xl border border-line bg-[#0c0d10] shadow-[0_30px_100px_rgba(0,0,0,0.7)]"
      >
        {pendingDeploy ? (
          <div>
            <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
              <div className="min-w-0">
                <h2 id="predeploy-dockerfile-title" className="truncate text-[14px] font-medium text-fg">
                  Deploy {pendingDeploy.name}
                </h2>
                <p className="mt-0.5 truncate font-mono text-[11px] text-dim">
                  {pendingDeploy.branch}
                </p>
              </div>
              <button
                type="button"
                onClick={closeDeployModal}
                className="icon-btn h-7 w-7 shrink-0"
                aria-label="Close"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="px-5 py-4">
              <DockerfileGuide />
            </div>

            <div className="flex flex-col-reverse gap-2 border-t border-line bg-white/[0.012] px-5 py-3.5 sm:flex-row sm:items-center sm:justify-end">
              <button type="button" onClick={closeDeployModal} className="btn-secondary">
                Cancel
              </button>
              <button type="button" onClick={() => void confirmDeploy()} className="btn-primary">
                <Rocket className="h-3.5 w-3.5" />
                Deploy now
              </button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

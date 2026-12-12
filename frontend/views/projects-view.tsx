"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  GitBranch,
  Loader2,
  Plus,
  RefreshCw,
  Rocket,
  TriangleAlert,
} from "lucide-react";
import { api } from "@/lib/api";
import type { Deployment, Project } from "@/lib/types";
import ProjectCard from "@/components/project-card";
import AddProjectModal from "@/components/add-project-modal";
import EmptyState from "@/components/empty-state";
import { useSocket } from "@/components/socket-provider";
import { useToast } from "@/components/toast-provider";

export default function ProjectsView({
  onOpenLogs,
}: {
  onOpenLogs: (deployment: Deployment) => void;
}) {
  const { socket } = useSocket();
  const { pushToast } = useToast();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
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
        title: "Pipeline queued",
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

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <p className="muted-label">Connected repositories</p>
            <span className="rounded-full border border-white/10 bg-white/[0.03] px-1.5 py-0.5 font-mono text-[9px] text-zinc-500">
              {projects.length}
            </span>
          </div>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-zinc-500">
            Each project clones its tracked branch, optionally runs tests, builds a Docker image and
            launches it on an auto-assigned host port.
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => void loadProjects(true)}
            disabled={refreshing || loading}
            className="btn-secondary h-9 px-3 text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="btn-primary h-9 px-3.5 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            Connect repo
          </button>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {error ? (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="flex items-center gap-2 rounded-xl border border-rose-500/20 bg-rose-500/[0.05] px-4 py-3">
              <TriangleAlert className="h-4 w-4 shrink-0 text-rose-400" />
              <p className="min-w-0 flex-1 text-xs text-rose-300">{error}</p>
              <button
                type="button"
                onClick={() => void loadProjects(true)}
                className="text-[10px] font-semibold uppercase tracking-wide text-rose-300 hover:text-rose-200"
              >
                Retry
              </button>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {[0, 1, 2].map((card) => (
            <div
              key={card}
              className="rounded-2xl border border-white/10 bg-zinc-900/30 p-5"
            >
              <div className="flex items-center gap-3">
                <div className="skeleton h-10 w-10 rounded-xl" />
                <div className="flex-1 space-y-2">
                  <div className="skeleton h-3 w-32" />
                  <div className="skeleton h-2.5 w-44" />
                </div>
              </div>
              <div className="skeleton mt-5 h-12 w-full" />
              <div className="mt-5 space-y-3">
                {[0, 1, 2, 3].map((row) => (
                  <div key={row} className="flex items-center gap-2">
                    <div className="skeleton h-4 w-12" />
                    <div className="skeleton h-2.5 flex-1" />
                  </div>
                ))}
              </div>
              <div className="skeleton mt-5 h-9 w-full" />
            </div>
          ))}
        </div>
      ) : projects.length === 0 ? (
        <EmptyState
          icon={GitBranch}
          title="No repositories connected"
          description="Connect a public GitHub repository that contains a Dockerfile at its root. DeployDeck handles git, tests, Docker builds, registry pushes and the container runtime."
          action={
            <button type="button" onClick={() => setAddOpen(true)} className="btn-primary">
              <Rocket className="h-4 w-4" />
              Connect your first repository
            </button>
          }
          className="py-20"
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {projects.map((project, index) => (
            <ProjectCard
              key={project.id}
              project={project}
              activeDeployment={activeByProject[project.id] ?? null}
              deploying={deployingId === project.id}
              onDeploy={(selected) => void deploy(selected)}
              onDelete={removeProject}
              onOpenLogs={onOpenLogs}
              index={index}
            />
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.015] px-4 py-3 text-[10px] text-zinc-600">
        <span className="inline-flex items-center gap-1.5">
          <Loader2 className="h-3 w-3 text-emerald-500/60" />
          Push events trigger deployments through the GitHub webhook endpoint.
        </span>
        <span className="font-mono">/api/webhooks/github</span>
      </div>

      <AddProjectModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onCreated={(project) => {
          setProjects((current) => [project, ...current]);
          setError(null);
        }}
      />
    </div>
  );
}

"use client";

import { useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, HardDrive, Loader2, Plus, Save, Server, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import type { Project, VolumeMount } from "@/lib/types";
import DockerfileTemplatePicker from "./dockerfile-template-picker";
import { Modal } from "./modal";
import { useToast } from "./toast-provider";

export default function ProjectSettingsTab({
  project,
  onUpdated,
  onDeleted,
}: {
  project: Project;
  onUpdated: (project: Project) => void;
  onDeleted: (projectId: number) => void;
}) {
  const { pushToast } = useToast();

  // General & Runtime settings
  const [name, setName] = useState(project.name);
  const [branch, setBranch] = useState(project.branch);
  const [rootDir, setRootDir] = useState(project.rootDir || ".");
  const [dockerfilePath, setDockerfilePath] = useState(project.dockerfilePath || "Dockerfile");
  const [hostPort, setHostPort] = useState(project.hostPort ? String(project.hostPort) : "");
  const [containerPort, setContainerPort] = useState(String(project.containerPort));
  const [testCommand, setTestCommand] = useState(project.testCommand || "");
  const [dockerImage, setDockerImage] = useState(project.dockerImage || "");
  const [restartPolicy, setRestartPolicy] = useState(project.restartPolicy || "unless-stopped");
  const [useBuildCache, setUseBuildCache] = useState(project.useBuildCache);
  const [healthCheckPath, setHealthCheckPath] = useState(project.healthCheckPath || "/");
  const [healthCheckTimeout, setHealthCheckTimeout] = useState(
    String(project.healthCheckTimeout || 30),
  );
  const [customDockerfile, setCustomDockerfile] = useState(project.customDockerfile || "");
  const [volumes, setVolumes] = useState<VolumeMount[]>(
    Array.isArray(project.volumes) ? project.volumes : [],
  );
  const [saving, setSaving] = useState(false);
  const [savingOverride, setSavingOverride] = useState(false);

  // Delete confirmation modal
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirmName, setDeleteConfirmName] = useState("");
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setName(project.name);
    setBranch(project.branch);
    setRootDir(project.rootDir || ".");
    setDockerfilePath(project.dockerfilePath || "Dockerfile");
    setHostPort(project.hostPort ? String(project.hostPort) : "");
    setContainerPort(String(project.containerPort));
    setTestCommand(project.testCommand || "");
    setDockerImage(project.dockerImage || "");
    setRestartPolicy(project.restartPolicy || "unless-stopped");
    setUseBuildCache(project.useBuildCache);
    setHealthCheckPath(project.healthCheckPath || "/");
    setHealthCheckTimeout(String(project.healthCheckTimeout || 30));
    setCustomDockerfile(project.customDockerfile || "");
    setVolumes(Array.isArray(project.volumes) ? project.volumes : []);
  }, [project]);

  const saveSettings = async (event: FormEvent) => {
    event.preventDefault();
    const cleanedVolumes: VolumeMount[] = [];
    for (const row of volumes) {
      const host = row.hostPath.trim();
      const target = row.containerPath.trim();
      if (!host && !target) continue;
      if (!host || !target) {
        pushToast({
          type: "error",
          title: "Invalid volume mount",
          message: "Both host path and container path are required.",
        });
        return;
      }
      cleanedVolumes.push({ hostPath: host, containerPath: target });
    }

    setSaving(true);
    try {
      const updated = await api.updateProject(project.id, {
        name: name.trim(),
        branch: branch.trim(),
        rootDir: rootDir.trim() || ".",
        dockerfilePath: dockerfilePath.trim() || "Dockerfile",
        hostPort: hostPort.trim() ? Number(hostPort) : null,
        containerPort: Number(containerPort),
        testCommand: testCommand.trim(),
        dockerImage: dockerImage.trim(),
        restartPolicy,
        useBuildCache,
        healthCheckPath: healthCheckPath.trim() || "/",
        healthCheckTimeout: Number(healthCheckTimeout) || 30,
        customDockerfile: customDockerfile.trim() ? customDockerfile.trim() : null,
        volumes: cleanedVolumes,
      });
      onUpdated(updated);
      pushToast({
        type: "success",
        title: "Settings saved",
        message: "Redeploy this project to apply build or container changes.",
      });
    } catch (err) {
      pushToast({
        type: "error",
        title: "Could not save settings",
        message: err instanceof Error ? err.message : "Validation error.",
      });
    } finally {
      setSaving(false);
    }
  };

  const saveDockerfileOverride = async () => {
    setSavingOverride(true);
    try {
      const updated = await api.updateProject(project.id, {
        containerPort: Number(containerPort) || project.containerPort,
        customDockerfile: customDockerfile.trim() ? customDockerfile.trim() : null,
      });
      onUpdated(updated);
      pushToast({
        type: "success",
        title: updated.customDockerfile
          ? "Custom Dockerfile override saved"
          : "Reverted to Auto-Detect",
        message: "Redeploy to build using the updated Dockerfile configuration.",
      });
    } catch (err) {
      pushToast({
        type: "error",
        title: "Could not save Dockerfile override",
        message: err instanceof Error ? err.message : "Validation error.",
      });
    } finally {
      setSavingOverride(false);
    }
  };

  const handleDeleteProject = async () => {
    if (deleteConfirmName.trim() !== project.name) return;
    setDeleting(true);
    try {
      await api.deleteProject(project.id);
      pushToast({
        type: "success",
        title: "Project deleted",
        message: `${project.name} and its containers/images were removed.`,
      });
      setDeleteOpen(false);
      onDeleted(project.id);
    } catch (err) {
      pushToast({
        type: "error",
        title: "Delete failed",
        message: err instanceof Error ? err.message : "Could not delete project.",
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <form onSubmit={(e) => void saveSettings(e)} className="panel overflow-hidden">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">General &amp; Runtime Settings</h2>
            <p className="panel-caption mt-0.5">
              Update project identity, Git branch, ports, health checks, and persistent storage.
            </p>
          </div>
          <Server className="h-4 w-4 text-dim" strokeWidth={1.75} />
        </div>

        <div className="space-y-6 p-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="settings-project-name" className="field-label">
                Project Name
              </label>
              <input
                id="settings-project-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="input-field"
              />
              <p className="field-hint">Display name shown across DeployeDeck and deployment alerts.</p>
            </div>
            <div>
              <label htmlFor="settings-git-branch" className="field-label">
                Git Branch
              </label>
              <input
                id="settings-git-branch"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                required
                className="input-field font-mono text-[12px]"
              />
              <p className="field-hint">Branch cloned on manual builds and auto-deploy pushes.</p>
            </div>
          </div>

          <div className="border-t border-line pt-5">
            <h3 className="text-[12.5px] font-medium text-fg">Build &amp; Container Ports</h3>
            <p className="mt-0.5 text-[11.5px] text-dim">
              Configure monorepo subdirectory paths, port forwarding, and Docker restart policy.
            </p>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="field-label">Root Directory</label>
                <input
                  value={rootDir}
                  onChange={(e) => setRootDir(e.target.value)}
                  placeholder="."
                  className="input-field font-mono text-[12px]"
                />
                <p className="field-hint">Relative folder containing your app (default: `.`).</p>
              </div>
              <div>
                <label className="field-label">Dockerfile Path</label>
                <input
                  value={dockerfilePath}
                  onChange={(e) => setDockerfilePath(e.target.value)}
                  placeholder="Dockerfile"
                  className="input-field font-mono text-[12px]"
                />
                <p className="field-hint">Auto-detected if missing from repository.</p>
              </div>
              <div>
                <label className="field-label">Host Port (blank = auto)</label>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={hostPort}
                  onChange={(e) => setHostPort(e.target.value)}
                  placeholder="Auto (8001–8099)"
                  className="input-field font-mono text-[12px]"
                />
                <p className="field-hint">Fixed host port if required, otherwise auto-assigned.</p>
              </div>
              <div>
                <label className="field-label">Container Port</label>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={containerPort}
                  onChange={(e) => setContainerPort(e.target.value)}
                  required
                  className="input-field font-mono text-[12px]"
                />
                <p className="field-hint">Internal port your application listens on.</p>
              </div>
              <div>
                <label className="field-label">Health Check Path</label>
                <input
                  value={healthCheckPath}
                  onChange={(e) => setHealthCheckPath(e.target.value)}
                  placeholder="/"
                  className="input-field font-mono text-[12px]"
                />
                <p className="field-hint">Polled before promoting a new container.</p>
              </div>
              <div>
                <label className="field-label">Health Check Timeout (seconds)</label>
                <input
                  type="number"
                  min={5}
                  max={300}
                  value={healthCheckTimeout}
                  onChange={(e) => setHealthCheckTimeout(e.target.value)}
                  className="input-field font-mono text-[12px]"
                />
                <p className="field-hint">Rolls back automatically if health check times out.</p>
              </div>
              <div>
                <label className="field-label">Test Command (optional)</label>
                <input
                  value={testCommand}
                  onChange={(e) => setTestCommand(e.target.value)}
                  placeholder="npm test"
                  className="input-field font-mono text-[12px]"
                />
                <p className="field-hint">Runs before image build; non-zero exit cancels deploy.</p>
              </div>
              <div>
                <label className="field-label">Docker Hub Image (optional)</label>
                <input
                  value={dockerImage}
                  onChange={(e) => setDockerImage(e.target.value)}
                  placeholder="username/app"
                  className="input-field font-mono text-[12px]"
                />
                <p className="field-hint">Pushes versioned images when logged into registry.</p>
              </div>
              <div>
                <label className="field-label">Restart Policy</label>
                <select
                  value={restartPolicy}
                  onChange={(e) => setRestartPolicy(e.target.value)}
                  className="input-field text-[12px]"
                >
                  <option value="unless-stopped">unless-stopped (recommended for EC2)</option>
                  <option value="always">always</option>
                  <option value="on-failure">on-failure</option>
                  <option value="no">no</option>
                </select>
              </div>
              <div className="flex items-end pb-1">
                <label className="inline-flex cursor-pointer items-center gap-2.5 rounded-md border border-line bg-canvas px-3 py-2 text-[12px] text-fg">
                  <input
                    type="checkbox"
                    checked={useBuildCache}
                    onChange={(e) => setUseBuildCache(e.target.checked)}
                    className="accent-[#fafafa]"
                  />
                  <span>Use Docker build cache</span>
                </label>
              </div>
            </div>
          </div>

          <div className="border-t border-line pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <HardDrive className="h-4 w-4 text-dim" strokeWidth={1.75} />
                <div>
                  <h3 className="text-[12.5px] font-medium text-fg">Persistent Volumes</h3>
                  <p className="text-[11.5px] text-dim">
                    Bind host directories into the container so SQLite DBs and uploads survive rebuilds.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  setVolumes((prev) => [...prev, { hostPath: "", containerPath: "/app/data" }])
                }
                className="btn-secondary h-7 px-2.5 text-[11px]"
              >
                <Plus className="h-3 w-3" strokeWidth={1.75} />
                Add Volume
              </button>
            </div>

            {volumes.length > 0 ? (
              <div className="mt-3 space-y-2">
                {volumes.map((mount, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
                  >
                    <input
                      value={mount.hostPath}
                      onChange={(e) =>
                        setVolumes((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, hostPath: e.target.value } : row)),
                        )
                      }
                      placeholder="/home/ubuntu/app-data"
                      className="input-field h-8 font-mono text-[11.5px]"
                    />
                    <input
                      value={mount.containerPath}
                      onChange={(e) =>
                        setVolumes((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, containerPath: e.target.value } : row,
                          ),
                        )
                      }
                      placeholder="/app/data"
                      className="input-field h-8 font-mono text-[11.5px]"
                    />
                    <button
                      type="button"
                      onClick={() => setVolumes((prev) => prev.filter((_, i) => i !== idx))}
                      className="icon-btn h-8 w-8 justify-self-end text-dim hover:text-[#ef4444]"
                      aria-label="Remove volume"
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          <div className="border-t border-line pt-5">
            <DockerfileTemplatePicker
              customDockerfile={customDockerfile}
              onChangeCustomDockerfile={setCustomDockerfile}
              onSuggestedPort={(suggestedPort) => setContainerPort(String(suggestedPort))}
              onSaveOverride={() => void saveDockerfileOverride()}
              savingOverride={savingOverride}
              disabled={saving || savingOverride}
            />
          </div>

          <div className="flex justify-end border-t border-line pt-4">
            <button type="submit" disabled={saving} className="btn-primary h-9 px-4">
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
              ) : (
                <Save className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
              {saving ? "Saving…" : "Save Settings"}
            </button>
          </div>
        </div>
      </form>

      <section className="overflow-hidden rounded-lg border border-red-500/30 bg-red-500/[0.03]">
        <div className="border-b border-red-500/20 px-5 py-3">
          <h2 className="text-[13px] font-semibold text-[#ef4444]">Danger Zone</h2>
          <p className="mt-0.5 text-[11.5px] text-dim">
            Irreversible actions that permanently tear down this deployment and its data.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-4 p-5">
          <div>
            <p className="text-[13px] font-medium text-fg">Delete {project.name}</p>
            <p className="mt-0.5 text-[11.5px] text-muted">
              Stops containers, deletes Docker images, removes{" "}
              <code className="font-mono">data/envs/project-{project.id}.env</code>, and wipes database records.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setDeleteConfirmName("");
              setDeleteOpen(true);
            }}
            className="btn-danger h-8 px-3.5 text-[12px]"
          >
            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
            Delete Project
          </button>
        </div>
      </section>

      <Modal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        labelledBy="delete-project-title"
        className="max-w-[460px] overflow-hidden rounded-lg border border-red-500/25 bg-panel shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
      >
        <div className="space-y-4 p-5">
          <div className="flex items-start gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-danger/30 bg-danger/10 text-danger">
              <AlertTriangle className="h-4 w-4" strokeWidth={1.75} />
            </span>
            <div>
              <h3 id="delete-project-title" className="text-[14px] font-semibold text-fg">
                Delete project {project.name}
              </h3>
              <p className="mt-1 text-[11.5px] leading-5 text-muted">
                This permanently removes containers, Docker images, logs, and{" "}
                <code className="font-mono">.env</code> files. Type{" "}
                <code className="font-mono text-fg">{project.name}</code> to confirm.
              </p>
            </div>
          </div>

          <input
            value={deleteConfirmName}
            onChange={(e) => setDeleteConfirmName(e.target.value)}
            placeholder={project.name}
            autoFocus
            className="input-field font-mono text-[12px]"
          />

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setDeleteOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleDeleteProject()}
              disabled={deleting || deleteConfirmName.trim() !== project.name}
              className="btn-danger"
            >
              {deleting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
              ) : (
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
              {deleting ? "Deleting…" : "Confirm Delete"}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

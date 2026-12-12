"use client";

import { useEffect, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  FolderGit2,
  GitBranch,
  Loader2,
  Plus,
  TestTube2,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import type { CreateProjectPayload, Project } from "@/lib/types";
import { Modal } from "./modal";
import { useToast } from "./toast-provider";

const EMPTY_FORM = {
  name: "",
  repoUrl: "",
  branch: "main",
  testCommand: "",
  dockerImage: "",
  containerPort: "3000",
};

export default function AddProjectModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (project: Project) => void;
}) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { pushToast } = useToast();

  useEffect(() => {
    if (!open) return;
    setForm(EMPTY_FORM);
    setError(null);
    setSubmitting(false);
  }, [open]);

  const update = (field: keyof typeof EMPTY_FORM, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    if (form.name.trim().length < 2) {
      setError("Project name must be at least 2 characters.");
      return;
    }
    if (!/^https?:\/\/github\.com\/[^/]+\/[^/]+\/?$/i.test(form.repoUrl.trim())) {
      setError("Enter a GitHub URL like https://github.com/owner/repository.");
      return;
    }

    const port = Number(form.containerPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      setError("Container port must be a number between 1 and 65535.");
      return;
    }

    const payload: CreateProjectPayload = {
      name: form.name.trim(),
      repoUrl: form.repoUrl.trim(),
      branch: form.branch.trim() || "main",
      testCommand: form.testCommand.trim(),
      dockerImage: form.dockerImage.trim(),
      containerPort: port,
    };

    setSubmitting(true);
    try {
      const project = await api.createProject(payload);
      onCreated(project);
      pushToast({
        type: "success",
        title: "Repository connected",
        message: `${project.name} is ready for its first deployment.`,
      });
      onClose();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Could not connect the repository.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      labelledBy="add-project-title"
      className="max-w-2xl overflow-hidden rounded-2xl border border-white/10 bg-[#0b0b0e] shadow-panel"
    >
      <form onSubmit={submit}>
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.07] px-5 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-emerald-400">
              <FolderGit2 className="h-[18px] w-[18px]" />
            </span>
            <div>
              <h2 id="add-project-title" className="text-base font-semibold text-zinc-100">
                Connect a repository
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500">
                GitHub repositories deploy from a Dockerfile at the repo root.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="icon-button h-8 w-8 shrink-0"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[68vh] space-y-4 overflow-y-auto px-5 py-5 sm:px-6">
          <AnimatePresence initial={false}>
            {error ? (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className="overflow-hidden"
              >
                <div className="flex items-start gap-2 rounded-lg border border-rose-500/20 bg-rose-500/[0.06] px-3 py-2.5">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                  <p className="text-xs leading-5 text-rose-300">{error}</p>
                </div>
              </motion.div>
            ) : null}
          </AnimatePresence>

          <div>
            <label htmlFor="project-name" className="field-label">
              Project name
            </label>
            <input
              id="project-name"
              value={form.name}
              onChange={(event) => update("name", event.target.value)}
              className="input-field"
              placeholder="acme-dashboard"
              autoFocus
              autoComplete="off"
              maxLength={60}
            />
          </div>

          <div>
            <label htmlFor="repo-url" className="field-label">
              GitHub repository URL
            </label>
            <div className="relative">
              <GitBranch className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-600" />
              <input
                id="repo-url"
                value={form.repoUrl}
                onChange={(event) => update("repoUrl", event.target.value)}
                className="input-field pl-9"
                placeholder="https://github.com/owner/repository"
                autoComplete="off"
                spellCheck={false}
              />
            </div>
            <p className="mt-1.5 text-[11px] text-zinc-600">
              Public GitHub repositories work out of the box. A GitHub token enables private API
              metadata but clone access still uses the server&apos;s git configuration.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="branch" className="field-label">
                Branch
              </label>
              <input
                id="branch"
                value={form.branch}
                onChange={(event) => update("branch", event.target.value)}
                className="input-field font-mono text-xs"
                placeholder="main"
                autoComplete="off"
                spellCheck={false}
              />
            </div>
            <div>
              <label htmlFor="container-port" className="field-label">
                App port inside container
              </label>
              <input
                id="container-port"
                type="number"
                min={1}
                max={65535}
                value={form.containerPort}
                onChange={(event) => update("containerPort", event.target.value)}
                className="input-field font-mono text-xs"
                placeholder="3000"
              />
            </div>
          </div>

          <div>
            <label htmlFor="test-command" className="field-label">
              Test command <span className="normal-case tracking-normal text-zinc-600">(optional)</span>
            </label>
            <div className="relative">
              <TestTube2 className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-600" />
              <input
                id="test-command"
                value={form.testCommand}
                onChange={(event) => update("testCommand", event.target.value)}
                className="input-field pl-9 font-mono text-xs"
                placeholder="npm test"
                autoComplete="off"
                spellCheck={false}
              />
            </div>
            <p className="mt-1.5 text-[11px] text-zinc-600">
              Runs inside the cloned repository before the image is built. A non-zero exit code
              aborts the deployment.
            </p>
          </div>

          <div>
            <label htmlFor="docker-image" className="field-label">
              Docker Hub image <span className="normal-case tracking-normal text-zinc-600">(optional)</span>
            </label>
            <div className="relative">
              <Plus className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-600" />
              <input
                id="docker-image"
                value={form.dockerImage}
                onChange={(event) => update("dockerImage", event.target.value)}
                className="input-field pl-9 font-mono text-xs"
                placeholder="username/app"
                autoComplete="off"
                spellCheck={false}
              />
            </div>
            <p className="mt-1.5 text-[11px] text-zinc-600">
              When set, the image is pushed as <code className="text-zinc-400">image:v&lt;deploymentId&gt;</code>.
              Run <code className="text-zinc-400">docker login</code> on the EC2 host first.
            </p>
          </div>

          <div className="rounded-lg border border-sky-500/15 bg-sky-500/[0.04] px-3 py-2.5">
            <div className="flex items-start gap-2">
              <GitBranch className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-400/80" />
              <p className="text-[11px] leading-5 text-zinc-500">
                Your application must listen on{" "}
                <code className="text-zinc-300">0.0.0.0:{form.containerPort || "3000"}</code>{" "}
                inside the container. The portal maps it to the next free host port starting at
                8001.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-col-reverse gap-2 border-t border-white/[0.07] bg-white/[0.015] px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p className="text-[10px] uppercase tracking-[0.14em] text-zinc-600">
            Pipeline: clone → test → build → push → run
          </p>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="btn-secondary flex-1 sm:flex-none">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="btn-primary flex-1 sm:flex-none">
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FolderGit2 className="h-4 w-4" />
              )}
              {submitting ? "Connecting…" : "Connect repository"}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  AlertCircle,
  Check,
  Copy,
  Github,
  GitBranch,
  Loader2,
  Plus,
  Terminal,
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

const DOCKERFILES = {
  HTML: ["FROM nginx:alpine", "COPY . /usr/share/nginx/html", "EXPOSE 80"].join("\n"),
  React: [
    "FROM node:22-alpine AS builder",
    "WORKDIR /app",
    "COPY package*.json ./",
    "RUN npm install",
    "COPY . .",
    "RUN npm run build",
    "",
    "FROM nginx:alpine",
    "COPY --from=builder /app/dist /usr/share/nginx/html",
    "EXPOSE 80",
  ].join("\n"),
};

function deriveName(repoUrl: string): string {
  const match = repoUrl.trim().match(/^https?:\/\/github\.com\/[^/]+\/([^/?#]+?)(?:\.git)?\/?$/i);
  return match ? match[1] : "";
}

function DockerfileGuide() {
  const [template, setTemplate] = useState<keyof typeof DOCKERFILES>("HTML");
  const [copied, setCopied] = useState(false);
  const copiedTimeout = useRef<number | null>(null);
  const dockerfile = DOCKERFILES[template];

  useEffect(
    () => () => {
      if (copiedTimeout.current !== null) window.clearTimeout(copiedTimeout.current);
    },
    [],
  );

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(dockerfile);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = dockerfile;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
    }

    setCopied(true);
    if (copiedTimeout.current !== null) window.clearTimeout(copiedTimeout.current);
    copiedTimeout.current = window.setTimeout(() => setCopied(false), 2_000);
  };

  return (
    <div className="space-y-2.5">
      <p className="text-[11px] leading-5 text-dim">
        Add a Dockerfile to the root of your Git repository before deploying.
      </p>
      <div className="overflow-hidden rounded-md border border-line bg-[#0a0b0d]">
        <div className="flex items-center justify-between border-b border-line px-2 py-1.5">
          <div className="flex items-center gap-1" role="group" aria-label="Dockerfile template">
            {(["HTML", "React"] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={template === option}
                onClick={() => setTemplate(option)}
                className={`rounded px-2 py-1 text-[10.5px] transition ${
                  template === option
                    ? "bg-white/[0.08] text-fg"
                    : "text-dim hover:bg-white/[0.04] hover:text-fg"
                }`}
              >
                {option}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void copy()}
            className="inline-flex items-center gap-1.5 rounded px-2 py-1 text-[10.5px] text-dim transition hover:bg-white/[0.05] hover:text-fg"
          >
            {copied ? <Check className="h-3 w-3 text-accent" /> : <Copy className="h-3 w-3" />}
            {copied ? "Copied!" : "Copy"}
          </button>
        </div>
        <pre className="overflow-x-auto p-3 font-mono text-[11px] leading-[1.65] text-muted">
          <code>{dockerfile}</code>
        </pre>
      </div>
    </div>
  );
}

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
  const [nameTouched, setNameTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { pushToast } = useToast();

  useEffect(() => {
    if (!open) return;
    setForm(EMPTY_FORM);
    setNameTouched(false);
    setError(null);
    setSubmitting(false);
  }, [open]);

  const update = (field: keyof typeof EMPTY_FORM, value: string) => {
    setError(null);
    setForm((current) => ({ ...current, [field]: value }));
  };

  const updateRepo = (value: string) => {
    setError(null);
    setForm((current) => ({
      ...current,
      repoUrl: value,
      name: nameTouched ? current.name : deriveName(value),
    }));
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
      setError(
        submitError instanceof Error ? submitError.message : "Could not connect the repository.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      labelledBy="add-project-title"
      className="max-w-[620px] overflow-hidden rounded-xl border border-line bg-[#0c0d10] shadow-[0_30px_100px_rgba(0,0,0,0.7)]"
    >
      <form onSubmit={submit}>
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="grid h-9 w-9 place-items-center rounded-lg border border-line bg-raised text-fg">
              <Github className="h-4 w-4" strokeWidth={1.8} />
            </span>
            <div>
              <h2 id="add-project-title" className="text-[14px] font-medium text-fg">
                Connect repository
              </h2>
              <p className="mt-0.5 text-[11.5px] text-dim">
                Deploy from a Dockerfile at the repository root.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="icon-btn h-7 w-7"
            aria-label="Close"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {error ? (
          <div
            role="alert"
            className="flex items-start gap-2 border-b border-danger/20 bg-danger/[0.06] px-5 py-2.5"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger" />
            <p className="text-[11.5px] leading-5 text-danger/90">{error}</p>
          </div>
        ) : null}

        <div className="max-h-[68vh] space-y-6 overflow-y-auto px-5 py-5">
          <section>
            <div className="mb-3 flex items-center gap-2">
              <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-dim">
                Repository
              </p>
              <span className="h-px flex-1 bg-line" />
            </div>

            <div>
              <label htmlFor="repo-url" className="field-label">
                GitHub repository URL
              </label>
              <div className="relative">
                <Github className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-dim" />
                <input
                  id="repo-url"
                  value={form.repoUrl}
                  onChange={(event) => updateRepo(event.target.value)}
                  className="input-field pl-9 font-mono text-[12px]"
                  placeholder="https://github.com/owner/repository"
                  autoFocus
                  autoComplete="off"
                  spellCheck={false}
                />
              </div>
              <p className="field-hint">
                Public repositories work without credentials. Private repositories use the git
                credential helper configured for the backend user.
              </p>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="project-name" className="field-label">
                  Project name
                </label>
                <input
                  id="project-name"
                  value={form.name}
                  onChange={(event) => {
                    setNameTouched(true);
                    update("name", event.target.value);
                  }}
                  className="input-field"
                  placeholder="my-app"
                  autoComplete="off"
                  maxLength={60}
                />
              </div>
              <div>
                <label htmlFor="branch" className="field-label">
                  Branch
                </label>
                <div className="relative">
                  <GitBranch className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-dim" />
                  <input
                    id="branch"
                    value={form.branch}
                    onChange={(event) => update("branch", event.target.value)}
                    className="input-field pl-9 font-mono text-[12px]"
                    placeholder="main"
                    autoComplete="off"
                    spellCheck={false}
                  />
                </div>
              </div>
            </div>
          </section>

          <DockerfileGuide />

          <section>
            <div className="mb-3 flex items-center gap-2">
              <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-dim">
                Build &amp; runtime
              </p>
              <span className="h-px flex-1 bg-line" />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-[160px_minmax(0,1fr)]">
              <div>
                <label htmlFor="container-port" className="field-label">
                  App port
                </label>
                <input
                  id="container-port"
                  type="number"
                  min={1}
                  max={65535}
                  value={form.containerPort}
                  onChange={(event) => update("containerPort", event.target.value)}
                  className="input-field font-mono text-[12px]"
                  placeholder="3000"
                />
              </div>
              <div>
                <label htmlFor="test-command" className="field-label">
                  Test command <span className="font-normal text-dim">— optional</span>
                </label>
                <div className="relative">
                  <TestTube2 className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-dim" />
                  <input
                    id="test-command"
                    value={form.testCommand}
                    onChange={(event) => update("testCommand", event.target.value)}
                    className="input-field pl-9 font-mono text-[12px]"
                    placeholder="npm test"
                    autoComplete="off"
                    spellCheck={false}
                  />
                </div>
              </div>
            </div>
            <p className="field-hint">
              The test command runs inside the cloned repository before the image is built. A
              non-zero exit code aborts the deployment.
            </p>

            <div className="mt-4">
              <label htmlFor="docker-image" className="field-label">
                Docker Hub image <span className="font-normal text-dim">— optional</span>
              </label>
              <div className="relative">
                <Plus className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-dim" />
                <input
                  id="docker-image"
                  value={form.dockerImage}
                  onChange={(event) => update("dockerImage", event.target.value)}
                  className="input-field pl-9 font-mono text-[12px]"
                  placeholder="username/app"
                  autoComplete="off"
                  spellCheck={false}
                />
              </div>
              <p className="field-hint">
                When set, the image is pushed as{" "}
                <code className="font-mono text-muted">image:v&lt;deploymentId&gt;</code>. Run{" "}
                <code className="font-mono text-muted">docker login</code> on the host first.
              </p>
            </div>
          </section>

          <div className="flex items-start gap-2.5 rounded-lg border border-accent/15 bg-accent/[0.04] px-3 py-2.5">
            <Terminal className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
            <p className="text-[11px] leading-5 text-muted">
              The application must listen on{" "}
              <code className="font-mono text-fg">0.0.0.0:{form.containerPort || "3000"}</code>{" "}
              inside the container. DeployDeck maps it to the next free host port starting at 8001.
            </p>
          </div>
        </div>

        <div className="flex flex-col-reverse gap-2 border-t border-line bg-white/[0.012] px-5 py-3.5 sm:flex-row sm:items-center sm:justify-end">
          <button type="button" onClick={onClose} className="btn-secondary">
            Cancel
          </button>
          <button type="submit" disabled={submitting} className="btn-primary">
            {submitting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Github className="h-3.5 w-3.5" />
            )}
            {submitting ? "Connecting…" : "Connect repository"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

import "dotenv/config";
import express, { NextFunction, Request, Response } from "express";
import cors from "cors";
import http from "http";
import os from "os";
import fs from "fs";
import fsp from "fs/promises";
import path from "path";
import net from "net";
import crypto from "crypto";
import { spawn } from "child_process";
import Docker from "dockerode";
import Database from "better-sqlite3";
import { simpleGit } from "simple-git";
import { Server as SocketIOServer } from "socket.io";

// Configuration

const PORT = Number(process.env.PORT || 4000);
const HOST = "0.0.0.0";
const BACKEND_DIR = __dirname;
const PROJECT_ROOT = path.resolve(BACKEND_DIR, "..");
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(PROJECT_ROOT, "data");
const LOGS_DIR = path.join(DATA_DIR, "logs");
const WORKSPACES_DIR = path.join(DATA_DIR, "workspaces");
const ENVS_DIR = path.join(DATA_DIR, "envs");
const DB_PATH = process.env.DATABASE_PATH
  ? path.resolve(process.env.DATABASE_PATH)
  : path.join(DATA_DIR, "portal.db");
const DOCKER_SOCKET = process.env.DOCKER_SOCKET || "/var/run/docker.sock";
const PORT_RANGE_START = Number(process.env.PORT_RANGE_START || 8001);
const PORT_RANGE_END = Number(process.env.PORT_RANGE_END || 8010);
const GITHUB_TOKEN = (process.env.GITHUB_TOKEN || "").trim();
const GITHUB_WEBHOOK_SECRET = (process.env.GITHUB_WEBHOOK_SECRET || "").trim();
const KEEP_WORKSPACES = process.env.KEEP_WORKSPACES === "true";
const GITHUB_CACHE_TTL_MS = Number(process.env.GITHUB_CACHE_TTL_MS || 60_000);

for (const dir of [DATA_DIR, LOGS_DIR, WORKSPACES_DIR, ENVS_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

// Database

const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    repo_url TEXT NOT NULL,
    branch TEXT NOT NULL DEFAULT 'main',
    test_command TEXT,
    docker_image TEXT,
    container_port INTEGER NOT NULL DEFAULT 3000,
    image_base TEXT NOT NULL,
    current_deployment_id INTEGER,
    created_at TEXT NOT NULL,
    last_deployed_at TEXT
  );

  CREATE TABLE IF NOT EXISTS deployments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    commit_sha TEXT,
    commit_message TEXT,
    branch TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued',
    image TEXT,
    container_id TEXT,
    host_port INTEGER,
    log_file TEXT NOT NULL DEFAULT '',
    error TEXT,
    trigger TEXT NOT NULL DEFAULT 'manual',
    created_at TEXT NOT NULL,
    started_at TEXT,
    finished_at TEXT,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    deployment_id INTEGER,
    read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (deployment_id) REFERENCES deployments(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS project_env_vars (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    key TEXT NOT NULL,
    value TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(project_id, key),
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_deployments_project ON deployments(project_id);
  CREATE INDEX IF NOT EXISTS idx_deployments_status ON deployments(status);
  CREATE INDEX IF NOT EXISTS idx_deployments_created ON deployments(created_at);
  CREATE INDEX IF NOT EXISTS idx_notifications_created ON notifications(created_at);
  CREATE INDEX IF NOT EXISTS idx_project_env_vars_project ON project_env_vars(project_id);
`);

// App / socket / docker

const app = express();
const httpServer = http.createServer(app);
const io = new SocketIOServer(httpServer, {
  cors: { origin: "*", methods: ["GET", "POST"] },
});

const docker = new Docker({ socketPath: DOCKER_SOCKET, timeout: 10_000 });

app.use(
  cors({
    origin: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-GitHub-Event", "X-Hub-Signature-256"],
  }),
);

app.use(
  express.json({
    limit: "2mb",
    verify: (req: Request & { rawBody?: Buffer }, _res, buf) => {
      req.rawBody = Buffer.from(buf);
    },
  }),
);

app.disable("x-powered-by");

// Types

type LogLevel = "info" | "stdout" | "stderr" | "success" | "error" | "warning";
type LogFn = (level: LogLevel, message: string) => void;

interface ProjectRecord {
  id: number;
  name: string;
  repoUrl: string;
  branch: string;
  testCommand: string | null;
  dockerImage: string | null;
  containerPort: number;
  imageBase: string;
  currentDeploymentId: number | null;
  createdAt: string;
  lastDeployedAt: string | null;
  currentDeploymentStatus: string | null;
  currentDeploymentImage: string | null;
  currentHostPort: number | null;
}

interface DeploymentRecord {
  id: number;
  projectId: number;
  projectName: string;
  imageBase: string;
  commitSha: string | null;
  commitMessage: string | null;
  branch: string;
  status: string;
  image: string | null;
  containerId: string | null;
  hostPort: number | null;
  logFile: string;
  error: string | null;
  trigger: string;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

interface NotificationRow {
  id: number;
  type: "success" | "error" | "info";
  title: string;
  message: string;
  deploymentId: number | null;
  read: number;
  createdAt: string;
}

interface NotificationRecord extends Omit<NotificationRow, "read"> {
  read: boolean;
}

interface DockerStatus {
  available: boolean;
  error: string | null;
  version: string | null;
  socket: string;
}

interface SerializedContainer {
  id: string;
  shortId: string;
  name: string;
  image: string;
  state: string;
  status: string;
  ports: Array<{ hostPort: number | null; containerPort: number; type: string }>;
  createdAt: string;
  projectId: number | null;
  deploymentId: number | null;
  managed: boolean;
}

interface GitHubPushPayload {
  ref?: string;
  deleted?: boolean;
  head_commit?: { id?: string; message?: string } | null;
  repository?: { html_url?: string; full_name?: string; clone_url?: string };
}

interface GitHubCommitResponse {
  sha: string;
  html_url?: string;
  commit?: { message?: string; author?: { name?: string; date?: string } };
  author?: { login?: string } | null;
}

interface CommitSummary {
  sha: string;
  shortSha: string;
  message: string;
  author: string;
  date: string;
  url: string;
}

interface DeploymentLogger {
  log: LogFn;
  close: () => Promise<void>;
}

interface EnvVarEntry {
  key: string;
  value: string;
}

interface CreateProjectInput {
  name: string;
  repoUrl: string;
  branch: string;
  testCommand: string | null;
  dockerImage: string | null;
  containerPort: number;
  imageBase: string;
}

// Helpers

class HttpError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}

const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction): void => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };

function nowIso(): string {
  return new Date().toISOString();
}

function round(value: number, digits = 1): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return String(error);
}

function dockerErrorMessage(error: unknown): string {
  const candidate = error as {
    json?: { message?: string };
    reason?: string;
    message?: string;
  };
  return (
    candidate?.json?.message ||
    candidate?.reason ||
    candidate?.message ||
    errorMessage(error)
  );
}

function truncate(value: string, max = 220): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max - 1)}…`;
}

function stripAnsi(value: string): string {
  // Covers CSI, OSC and the small set of single-character escapes emitted by CLIs.
  return value
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, "")
    .replace(/\u001b\][^\u0007]*(?:\u0007|\u001b\\)/g, "")
    .replace(/\u001b[@-_]/g, "")
    .replace(/\u0000/g, "");
}

function parseId(value: string, label = "id"): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) {
    throw new HttpError(400, `Invalid ${label}.`);
  }
  return id;
}

function firstLine(value: string | null | undefined): string | null {
  if (!value) return null;
  const line = value.split(/\r?\n/)[0]?.trim();
  return line || null;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${ms}ms.`));
    }, ms);
    timer.unref?.();

    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

// Validation / formatting

function normalizeGitHubUrl(input: string): { repoUrl: string; owner: string; repo: string } | null {
  let value = input.trim();
  if (!value) return null;

  value = value.replace(/\/+$/, "").replace(/\.git$/i, "");

  const sshMatch = value.match(/^git@github\.com:([^/]+)\/([^/]+)$/i);
  let owner = "";
  let repo = "";

  if (sshMatch) {
    owner = sshMatch[1] || "";
    repo = sshMatch[2] || "";
  } else {
    try {
      const url = new URL(value);
      if (!["http:", "https:"].includes(url.protocol)) return null;
      const host = url.hostname.toLowerCase();
      if (host !== "github.com" && host !== "www.github.com") return null;
      const parts = url.pathname.replace(/^\/+|\/+$/g, "").split("/");
      if (parts.length !== 2) return null;
      owner = parts[0] || "";
      repo = parts[1] || "";
    } catch {
      return null;
    }
  }

  if (!owner || !repo) return null;
  if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) return null;

  return {
    repoUrl: `https://github.com/${owner}/${repo}`,
    owner,
    repo,
  };
}

function normalizeBranch(input: unknown): string {
  const branch = String(input ?? "main").trim() || "main";
  if (
    branch.length > 200 ||
    !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(branch) ||
    branch.includes("..") ||
    branch.endsWith("/") ||
    branch.endsWith(".lock")
  ) {
    throw new HttpError(400, "Invalid branch name.");
  }
  return branch;
}

function normalizeDockerImage(input: unknown): string | null {
  if (input === undefined || input === null || String(input).trim() === "") return null;

  const value = String(input).trim().toLowerCase();
  const repoPattern =
    /^(?:[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::[0-9]{1,5})?\/)?[a-z0-9]+(?:[._-][a-z0-9]+)*(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)*$/;

  if (value.length > 200 || !repoPattern.test(value)) {
    throw new HttpError(
      400,
      "Invalid Docker Hub image name. Use a repository such as username/app (no tag), lowercase letters, numbers, dots, dashes or underscores.",
    );
  }
  return value;
}

function toImageBase(name: string): string {
  const base = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 42);
  return base || "app";
}

function uniqueImageBase(name: string): string {
  const rows = db.prepare("SELECT image_base AS imageBase FROM projects").all() as Array<{
    imageBase: string;
  }>;
  const used = new Set(rows.map((row) => row.imageBase));
  const base = toImageBase(name);

  if (!used.has(base)) return base;

  let suffix = 2;
  while (used.has(`${base}-${suffix}`)) suffix += 1;
  return `${base}-${suffix}`;
}

// Database queries

const PROJECT_SELECT = `
  SELECT
    p.id,
    p.name,
    p.repo_url AS repoUrl,
    p.branch,
    p.test_command AS testCommand,
    p.docker_image AS dockerImage,
    p.container_port AS containerPort,
    p.image_base AS imageBase,
    p.current_deployment_id AS currentDeploymentId,
    p.created_at AS createdAt,
    p.last_deployed_at AS lastDeployedAt,
    d.status AS currentDeploymentStatus,
    d.image AS currentDeploymentImage,
    d.host_port AS currentHostPort
  FROM projects p
  LEFT JOIN deployments d ON d.id = p.current_deployment_id
`;

const DEPLOYMENT_SELECT = `
  SELECT
    d.id,
    d.project_id AS projectId,
    p.name AS projectName,
    p.image_base AS imageBase,
    d.commit_sha AS commitSha,
    d.commit_message AS commitMessage,
    d.branch,
    d.status,
    d.image,
    d.container_id AS containerId,
    d.host_port AS hostPort,
    d.log_file AS logFile,
    d.error,
    d.trigger,
    d.created_at AS createdAt,
    d.started_at AS startedAt,
    d.finished_at AS finishedAt
  FROM deployments d
  JOIN projects p ON p.id = d.project_id
`;

function listProjects(): ProjectRecord[] {
  return db
    .prepare(`${PROJECT_SELECT} ORDER BY p.created_at DESC, p.id DESC`)
    .all() as ProjectRecord[];
}

function getProject(id: number): ProjectRecord | undefined {
  return db.prepare(`${PROJECT_SELECT} WHERE p.id = ?`).get(id) as ProjectRecord | undefined;
}

function getProjectByRepoUrl(repoUrl: string): ProjectRecord | undefined {
  return db
    .prepare(`${PROJECT_SELECT} WHERE lower(p.repo_url) = lower(?) LIMIT 1`)
    .get(repoUrl) as ProjectRecord | undefined;
}

function getProjectOrThrow(id: number): ProjectRecord {
  const project = getProject(id);
  if (!project) throw new HttpError(404, "Project not found.");
  return project;
}

function listDeployments(limit = 100): DeploymentRecord[] {
  return db
    .prepare(`${DEPLOYMENT_SELECT} ORDER BY d.id DESC LIMIT ?`)
    .all(limit) as DeploymentRecord[];
}

function getDeployment(id: number): DeploymentRecord | undefined {
  return db.prepare(`${DEPLOYMENT_SELECT} WHERE d.id = ?`).get(id) as
    | DeploymentRecord
    | undefined;
}

function getDeploymentOrThrow(id: number): DeploymentRecord {
  const deployment = getDeployment(id);
  if (!deployment) throw new HttpError(404, "Deployment not found.");
  return deployment;
}

function listNotifications(limit = 30): NotificationRecord[] {
  const rows = db
    .prepare(
      `SELECT id, type, title, message, deployment_id AS deploymentId, read, created_at AS createdAt
       FROM notifications ORDER BY id DESC LIMIT ?`,
    )
    .all(limit) as NotificationRow[];

  return rows.map((row) => ({ ...row, read: Boolean(row.read) }));
}

function createNotification(
  type: "success" | "error" | "info",
  title: string,
  message: string,
  deploymentId: number | null = null,
): NotificationRecord {
  const createdAt = nowIso();
  const result = db
    .prepare(
      `INSERT INTO notifications (type, title, message, deployment_id, read, created_at)
       VALUES (?, ?, ?, ?, 0, ?)`,
    )
    .run(type, title, message, deploymentId, createdAt);

  const row = db
    .prepare(
      `SELECT id, type, title, message, deployment_id AS deploymentId, read, created_at AS createdAt
       FROM notifications WHERE id = ?`,
    )
    .get(Number(result.lastInsertRowid)) as NotificationRow | undefined;

  const notification: NotificationRecord = row
    ? { ...row, read: Boolean(row.read) }
    : {
        id: Number(result.lastInsertRowid),
        type,
        title,
        message,
        deploymentId,
        read: false,
        createdAt,
      };

  io.emit("notification", notification);
  return notification;
}

function broadcastDeployment(deploymentId: number): void {
  const deployment = getDeployment(deploymentId);
  if (deployment) io.emit("deployment:update", deployment);
}

function isProjectDeploying(projectId: number): boolean {
  if (activeProjects.has(projectId)) return true;
  const row = db
    .prepare(
      "SELECT id FROM deployments WHERE project_id = ? AND status IN ('queued', 'running') LIMIT 1",
    )
    .get(projectId);
  return Boolean(row);
}

// GitHub commits proxy

const commitCache = new Map<string, { expiresAt: number; commits: CommitSummary[]; rateRemaining: string | null }>();

async function fetchLatestCommits(
  project: ProjectRecord,
): Promise<{ commits: CommitSummary[]; rateRemaining: string | null }> {
  const parsed = normalizeGitHubUrl(project.repoUrl);
  if (!parsed) throw new HttpError(400, "This project does not have a valid GitHub repository URL.");

  const cached = commitCache.get(parsed.repoUrl);
  if (cached && cached.expiresAt > Date.now()) {
    return { commits: cached.commits, rateRemaining: cached.rateRemaining };
  }

  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "DeployDeck-Portal",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (GITHUB_TOKEN) headers.Authorization = `Bearer ${GITHUB_TOKEN}`;

  let response: globalThis.Response;
  try {
    response = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/commits?per_page=5`,
      { headers, signal: AbortSignal.timeout(12_000) },
    );
  } catch (error) {
    throw new HttpError(502, `Could not reach the GitHub API: ${errorMessage(error)}`);
  }

  if (!response.ok) {
    if (response.status === 404) {
      throw new HttpError(404, "GitHub repository not found. Check that it is public and the URL is correct.");
    }
    if (response.status === 403 || response.status === 429) {
      const reset = response.headers.get("x-ratelimit-reset");
      const resetText = reset ? ` Rate limit resets at ${new Date(Number(reset) * 1000).toISOString()}.` : "";
      throw new HttpError(
        429,
        `GitHub API rate limit reached.${resetText} Add a GITHUB_TOKEN to the backend .env for a higher limit.`,
      );
    }
    throw new HttpError(502, `GitHub API request failed with status ${response.status}.`);
  }

  const data = (await response.json()) as GitHubCommitResponse[];
  const commits: CommitSummary[] = data.map((item) => ({
    sha: item.sha,
    shortSha: item.sha.slice(0, 7),
    message: firstLine(item.commit?.message) || "(no commit message)",
    author: item.commit?.author?.name || item.author?.login || "unknown",
    date: item.commit?.author?.date || new Date().toISOString(),
    url: item.html_url || `https://github.com/${parsed.owner}/${parsed.repo}/commit/${item.sha}`,
  }));

  const rateRemaining = response.headers.get("x-ratelimit-remaining");
  commitCache.set(parsed.repoUrl, {
    expiresAt: Date.now() + GITHUB_CACHE_TTL_MS,
    commits,
    rateRemaining,
  });

  return { commits, rateRemaining };
}

// Server stats

interface CpuSnapshot {
  idle: number;
  total: number;
  at: number;
  usage: number;
}

function cpuTimes(): { idle: number; total: number } {
  let idle = 0;
  let total = 0;
  for (const cpu of os.cpus()) {
    const times = cpu.times;
    idle += times.idle;
    total += times.user + times.nice + times.sys + times.idle + times.irq;
  }
  return { idle, total };
}

let lastCpuSnapshot: CpuSnapshot = {
  ...cpuTimes(),
  at: 0,
  usage: 0,
};

function cpuUsagePercent(): number {
  const now = Date.now();
  if (now - lastCpuSnapshot.at < 500) return lastCpuSnapshot.usage;

  const current = cpuTimes();
  const idleDelta = current.idle - lastCpuSnapshot.idle;
  const totalDelta = current.total - lastCpuSnapshot.total;
  let usage = lastCpuSnapshot.usage;

  if (totalDelta > 0) {
    usage = Math.max(0, Math.min(100, (1 - idleDelta / totalDelta) * 100));
  }

  lastCpuSnapshot = { ...current, at: now, usage: round(usage, 1) };
  return lastCpuSnapshot.usage;
}

let dockerStatusCache: { at: number; value: DockerStatus } | null = null;

async function getDockerStatus(force = false): Promise<DockerStatus> {
  if (!force && dockerStatusCache && Date.now() - dockerStatusCache.at < 6_000) {
    return dockerStatusCache.value;
  }

  let value: DockerStatus;
  try {
    await withTimeout(docker.ping(), 4_000, "Docker ping");
    let version: string | null = null;
    try {
      const info = await withTimeout(docker.version(), 2_500, "Docker version");
      version = info.Version || null;
    } catch {
      version = null;
    }
    value = { available: true, error: null, version, socket: DOCKER_SOCKET };
  } catch (error) {
    value = {
      available: false,
      error: dockerErrorMessage(error) || "Docker daemon is unreachable.",
      version: null,
      socket: DOCKER_SOCKET,
    };
  }

  dockerStatusCache = { at: Date.now(), value };
  return value;
}

async function requireDocker(): Promise<DockerStatus> {
  const status = await getDockerStatus(true);
  if (!status.available) {
    throw new HttpError(
      503,
      `Docker daemon is unavailable at ${DOCKER_SOCKET}. ${status.error || "Check that Docker is running and the socket is mounted."}`,
    );
  }
  return status;
}

function deploymentCounts(): {
  total: number;
  successful: number;
  failed: number;
  running: number;
  queued: number;
} {
  const row = db
    .prepare(
      `SELECT
         COUNT(*) AS total,
         COALESCE(SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END), 0) AS successful,
         COALESCE(SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END), 0) AS failed,
         COALESCE(SUM(CASE WHEN status = 'running' THEN 1 ELSE 0 END), 0) AS running,
         COALESCE(SUM(CASE WHEN status = 'queued' THEN 1 ELSE 0 END), 0) AS queued
       FROM deployments`,
    )
    .get() as { total: number; successful: number; failed: number; running: number; queued: number };

  return {
    total: Number(row.total) || 0,
    successful: Number(row.successful) || 0,
    failed: Number(row.failed) || 0,
    running: Number(row.running) || 0,
    queued: Number(row.queued) || 0,
  };
}

async function buildStats() {
  const dockerStatus = await getDockerStatus();
  const counts = deploymentCounts();
  let runningContainers = 0;
  let containerError: string | null = null;

  if (dockerStatus.available) {
    try {
      const containers = await withTimeout(
        docker.listContainers({ filters: { status: ["running"] } }),
        6_000,
        "Docker container list",
      );
      runningContainers = containers.length;
    } catch (error) {
      containerError = dockerErrorMessage(error);
    }
  }

  const totalMemory = os.totalmem();
  const freeMemory = os.freemem();
  const usedMemory = totalMemory - freeMemory;
  const memoryUsage = totalMemory > 0 ? (usedMemory / totalMemory) * 100 : 0;

  return {
    hostname: os.hostname(),
    platform: os.platform(),
    release: os.release(),
    arch: os.arch(),
    nodeVersion: process.version,
    cpuCount: os.cpus().length,
    cpuUsage: cpuUsagePercent(),
    loadAvg: os.loadavg().map((value) => round(value, 2)),
    memoryTotal: totalMemory,
    memoryUsed: usedMemory,
    memoryFree: freeMemory,
    memoryUsage: round(memoryUsage, 1),
    uptime: Math.round(os.uptime()),
    processUptime: Math.round(process.uptime()),
    totalDeployments: counts.total,
    successfulDeployments: counts.successful,
    failedDeployments: counts.failed,
    runningDeployments: counts.running,
    queuedDeployments: counts.queued,
    runningContainers,
    docker: {
      available: dockerStatus.available,
      error: dockerStatus.error || containerError,
      version: dockerStatus.version,
      socket: dockerStatus.socket,
    },
    serverTime: nowIso(),
  };
}

// Docker helpers

function serializeContainer(container: Docker.ContainerInfo): SerializedContainer {
  const labels = container.Labels || {};
  const projectId = labels["devportal.project"] ? Number(labels["devportal.project"]) : null;
  const deploymentId = labels["devportal.deployment"] ? Number(labels["devportal.deployment"]) : null;
  const name = (container.Names?.[0] || container.Id.slice(0, 12)).replace(/^\//, "");

  return {
    id: container.Id,
    shortId: container.Id.slice(0, 12),
    name,
    image: container.Image,
    state: container.State,
    status: container.Status,
    ports: (container.Ports || []).map((port) => ({
      hostPort: port.PublicPort ?? null,
      containerPort: port.PrivatePort,
      type: port.Type,
    })),
    createdAt: new Date(container.Created * 1000).toISOString(),
    projectId: Number.isFinite(projectId) ? projectId : null,
    deploymentId: Number.isFinite(deploymentId) ? deploymentId : null,
    managed: labels["devportal.managed"] === "true",
  };
}

async function stopProjectContainers(projectId: number, log?: LogFn): Promise<void> {
  let containers: Docker.ContainerInfo[];
  try {
    containers = await docker.listContainers({
      all: true,
      filters: { label: [`devportal.project=${projectId}`] },
    });
  } catch (error) {
    log?.("warning", `Could not query existing project containers: ${dockerErrorMessage(error)}`);
    return;
  }

  for (const info of containers) {
    const container = docker.getContainer(info.Id);
    if (info.State === "running" || info.State === "restarting" || info.State === "paused") {
      try {
        await container.stop({ t: 10 });
        log?.("stdout", `Stopped container ${info.Id.slice(0, 12)}.`);
      } catch (error) {
        const statusCode = (error as { statusCode?: number }).statusCode;
        if (statusCode !== 304 && statusCode !== 404) {
          log?.("warning", `Could not stop ${info.Id.slice(0, 12)}: ${dockerErrorMessage(error)}`);
        }
      }
    }

    try {
      await container.remove({ force: true });
      log?.("stdout", `Removed container ${info.Id.slice(0, 12)}.`);
    } catch (error) {
      const statusCode = (error as { statusCode?: number }).statusCode;
      if (statusCode !== 404) {
        log?.("warning", `Could not remove ${info.Id.slice(0, 12)}: ${dockerErrorMessage(error)}`);
      }
    }
  }
}

let reservedPorts = new Set<number>();

function isPortBindable(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once("error", () => resolve(false));
    server.listen({ port, host: "0.0.0.0", exclusive: true }, () => {
      server.close(() => resolve(true));
    });
  });
}

async function allocateHostPort(): Promise<number> {
  const usedPorts = new Set<number>();

  try {
    const containers = await docker.listContainers({ all: false });
    for (const container of containers) {
      for (const port of container.Ports || []) {
        if (port.PublicPort) usedPorts.add(port.PublicPort);
      }
    }
  } catch {
    // The daemon availability check already gives the user a clear error. We
    // still validate the port with a real bind below.
  }

  for (let port = PORT_RANGE_START; port <= PORT_RANGE_END; port += 1) {
    if (usedPorts.has(port) || reservedPorts.has(port)) continue;
    if (await isPortBindable(port)) {
      reservedPorts.add(port);
      return port;
    }
  }

  throw new Error(
    `No free host port in range ${PORT_RANGE_START}-${PORT_RANGE_END}. Set PORT_RANGE_START and PORT_RANGE_END in the backend .env to a larger range.`,
  );
}

function releaseHostPort(port: number): void {
  reservedPorts.delete(port);
}

const ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
const NON_SECRET_LITERALS = new Set([
  "production",
  "development",
  "localhost",
  "127.0.0.1",
  "0.0.0.0",
]);

function validateAndNormalizeEnvVars(raw: unknown): EnvVarEntry[] {
  if (!Array.isArray(raw)) {
    throw new HttpError(400, "Environment variables must be provided as an array.");
  }

  const deduped = new Map<string, string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") {
      throw new HttpError(400, "Each environment variable must be an object with key and value.");
    }
    const entry = item as Record<string, unknown>;
    const key = String(entry.key ?? "").trim();
    const value = String(entry.value ?? "");

    if (!key && !value) continue;

    if (!key || key.length > 256 || !ENV_KEY_PATTERN.test(key)) {
      throw new HttpError(
        400,
        `Invalid environment variable key "${key || "(empty)"}". Use letters, digits, and underscores starting with a letter or underscore.`,
      );
    }
    if (/[\r\n]/.test(value)) {
      throw new HttpError(
        400,
        `Environment variable "${key}" cannot contain newline characters.`,
      );
    }

    deduped.set(key, value);
  }

  return Array.from(deduped.entries()).map(([key, value]) => ({ key, value }));
}

function getProjectEnvVars(projectId: number): EnvVarEntry[] {
  return db
    .prepare("SELECT key, value FROM project_env_vars WHERE project_id = ? ORDER BY id ASC")
    .all(projectId) as EnvVarEntry[];
}

function envEntriesToRecord(vars: EnvVarEntry[]): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const { key, value } of vars) {
    env[key] = value;
  }
  return env;
}

function projectEnvFilePath(projectId: number): string {
  return path.join(ENVS_DIR, `project-${projectId}.env`);
}

function formatDockerEnvFile(vars: EnvVarEntry[]): string {
  if (vars.length === 0) return "";
  return `${vars.map(({ key, value }) => `${key}=${value.replace(/[\r\n]/g, "")}`).join("\n")}\n`;
}

function formatDotEnvLocal(vars: EnvVarEntry[]): string {
  if (vars.length === 0) return "";
  const lines = vars.map(({ key, value }) => {
    const clean = value.replace(/[\r\n]/g, "");
    if (clean === "" || /[\s#"'$]/.test(clean)) {
      const escaped = clean
        .replace(/\\/g, "\\\\")
        .replace(/"/g, '\\"')
        .replace(/\$/g, "\\$");
      return `${key}="${escaped}"`;
    }
    return `${key}=${clean}`;
  });
  return `${lines.join("\n")}\n`;
}

async function writeProjectRuntimeEnvFile(projectId: number, vars: EnvVarEntry[]): Promise<string> {
  const filePath = projectEnvFilePath(projectId);
  await fsp.mkdir(ENVS_DIR, { recursive: true });
  await fsp.writeFile(filePath, formatDockerEnvFile(vars), { encoding: "utf8", mode: 0o600 });
  await fsp.chmod(filePath, 0o600).catch(() => undefined);
  return filePath;
}

async function replaceProjectEnvVars(
  projectId: number,
  vars: EnvVarEntry[],
): Promise<EnvVarEntry[]> {
  const stamp = nowIso();
  const saveTx = db.transaction((entries: EnvVarEntry[]) => {
    db.prepare("DELETE FROM project_env_vars WHERE project_id = ?").run(projectId);
    const insert = db.prepare(
      `INSERT INTO project_env_vars (project_id, key, value, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
    );
    for (const entry of entries) {
      insert.run(projectId, entry.key, entry.value, stamp, stamp);
    }
  });

  saveTx(vars);
  await writeProjectRuntimeEnvFile(projectId, vars);
  return getProjectEnvVars(projectId);
}

function buildRedactionList(values: string[]): string[] {
  return Array.from(
    new Set(
      values
        .map((v) => v.trim())
        .filter((v) => v.length >= 6 && !NON_SECRET_LITERALS.has(v.toLowerCase())),
    ),
  ).sort((a, b) => b.length - a.length);
}

function redactSecrets(text: string, secretValues: string[]): string {
  let result = text;
  for (const secret of secretValues) {
    if (result.includes(secret)) {
      result = result.split(secret).join("[REDACTED]");
    }
  }
  return result;
}

function dockerCliEnv(): NodeJS.ProcessEnv {
  if (
    !process.env.DOCKER_HOST &&
    DOCKER_SOCKET &&
    DOCKER_SOCKET !== "/var/run/docker.sock" &&
    !DOCKER_SOCKET.startsWith("//./pipe/")
  ) {
    return { ...process.env, DOCKER_HOST: `unix://${DOCKER_SOCKET}` };
  }
  return process.env;
}

function runDockerCliCapture(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", args, {
      env: dockerCliEnv(),
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (chunk: Buffer | string) => {
      stdout += chunk.toString();
    });
    child.stderr?.on("data", (chunk: Buffer | string) => {
      stderr += chunk.toString();
    });
    child.on("error", (error: NodeJS.ErrnoException) => {
      reject(
        new Error(
          error.code === "ENOENT"
            ? 'Command not found: "docker". Install Docker on the server and try again.'
            : `Failed to run docker: ${error.message}`,
        ),
      );
    });
    child.on("close", (code) => {
      if (code === 0) {
        resolve(stdout.trim());
      } else {
        reject(new Error(stderr.trim() || `docker run exited with code ${code ?? "unknown"}.`));
      }
    });
  });
}

async function startProjectContainer(options: {
  project: ProjectRecord;
  deploymentId: number;
  image: string;
  hostPort: number;
  containerPort: number;
}): Promise<string> {
  const { project, deploymentId, image, hostPort, containerPort } = options;
  const containerName = `devportal-${project.imageBase.slice(0, 30)}-d${deploymentId}-${Date.now()
    .toString(36)
    .slice(-5)}`;

  const envVars = getProjectEnvVars(project.id);
  const envFilePath = await writeProjectRuntimeEnvFile(project.id, envVars);

  const containerId = await runDockerCliCapture([
    "run",
    "-d",
    "--name",
    containerName,
    "--restart",
    "unless-stopped",
    "--label",
    "devportal.managed=true",
    "--label",
    `devportal.project=${project.id}`,
    "--label",
    `devportal.deployment=${deploymentId}`,
    "--label",
    `devportal.project-name=${project.name}`,
    "-p",
    `0.0.0.0:${hostPort}:${containerPort}`,
    "-e",
    "NODE_ENV=production",
    "--env-file",
    envFilePath,
    "-e",
    `PORT=${containerPort}`,
    image,
  ]);

  const container = docker.getContainer(containerId || containerName);

  try {
    await new Promise((resolve) => setTimeout(resolve, 1_200));
    const info = await container.inspect();
    if (!info.State.Running) {
      throw new Error(
        `Container exited immediately with code ${info.State.ExitCode}. Make sure the app listens on 0.0.0.0:${containerPort} inside the container.`,
      );
    }
    return info.Id || containerId;
  } catch (error) {
    try {
      await container.remove({ force: true });
    } catch {
      // Ignore cleanup errors; the original failure is more useful.
    }
    throw error;
  }
}

// Pipeline logging / command execution

function createDeploymentLogger(
  deployment: DeploymentRecord,
  rawSecretValues: string[] = [],
): DeploymentLogger {
  const logPath = path.resolve(DATA_DIR, deployment.logFile);
  const logDir = path.dirname(logPath);
  fs.mkdirSync(logDir, { recursive: true });
  const secrets = buildRedactionList(rawSecretValues);

  const stream = fs.createWriteStream(logPath, { flags: "a" });
  stream.on("error", (error) => {
    console.error(`[deploy:${deployment.id}] log stream error:`, error);
  });

  let closed = false;

  const log: LogFn = (level, message) => {
    const clean = redactSecrets(
      stripAnsi(String(message))
        .replace(/\r\n|\n|\r/g, " ")
        .trimEnd(),
      secrets,
    );
    if (!clean.trim()) return;

    const stamp = new Date().toISOString().slice(11, 19);
    const line = `[${stamp}] ${clean}`;
    stream.write(`${line}\n`);
    io.emit("deployment:log", {
      deploymentId: deployment.id,
      line,
      level,
      timestamp: new Date().toISOString(),
    });
  };

  const close = (): Promise<void> =>
    new Promise((resolve) => {
      if (closed) {
        resolve();
        return;
      }
      closed = true;
      stream.end(resolve);
    });

  return { log, close };
}

async function runStreamingCommand(
  command: string,
  args: string[],
  options: {
    cwd: string;
    log: LogFn;
    env?: NodeJS.ProcessEnv;
    shell?: boolean;
  },
): Promise<void> {
  const printable = [command, ...args]
    .map((part) => (/\s/.test(part) ? JSON.stringify(part) : part))
    .join(" ");

  options.log("info", `$ ${printable}`);

  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      fn();
    };

    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(command, args, {
        cwd: options.cwd,
        env: { ...process.env, ...options.env },
        shell: Boolean(options.shell),
        windowsHide: true,
      });
    } catch (error) {
      reject(new Error(`Could not start "${command}": ${errorMessage(error)}`));
      return;
    }

    const attach = (stream: NodeJS.ReadableStream | null, level: LogLevel) => {
      if (!stream) return;
      let buffer = "";
      stream.on("data", (chunk: Buffer | string) => {
        buffer += chunk.toString();
        const parts = buffer.split(/\r\n|\n|\r/);
        buffer = parts.pop() || "";
        for (const line of parts) {
          if (line.trim()) options.log(level, line);
        }
      });
      stream.on("end", () => {
        if (buffer.trim()) {
          options.log(level, buffer);
          buffer = "";
        }
      });
    };

    attach(child.stdout, "stdout");
    attach(child.stderr, "stderr");

    child.on("error", (error: NodeJS.ErrnoException) => {
      const message =
        error.code === "ENOENT"
          ? `Command not found: "${command}". Install it on the server and try again.`
          : `Failed to run "${command}": ${error.message}`;
      options.log("error", message);
      finish(() => reject(new Error(message)));
    });

    child.on("close", (code) => {
      if (code === 0) {
        finish(resolve);
      } else {
        const message = `Command failed with exit code ${code ?? "unknown"}: ${printable}`;
        options.log("error", message);
        finish(() => reject(new Error(message)));
      }
    });
  });
}

// Deployment engine

const activeProjects = new Set<number>();

function triggerDeployment(
  project: ProjectRecord,
  options: {
    trigger?: "manual" | "webhook";
    commitSha?: string | null;
    commitMessage?: string | null;
    branch?: string;
  } = {},
): DeploymentRecord {
  if (isProjectDeploying(project.id)) {
    throw new HttpError(
      409,
      `A deployment for ${project.name} is already queued or running. Wait for it to finish.`,
    );
  }

  const branch = options.branch || project.branch;
  const trigger = options.trigger || "manual";
  const createdAt = nowIso();

  const result = db
    .prepare(
      `INSERT INTO deployments
        (project_id, commit_sha, commit_message, branch, status, log_file, trigger, created_at)
       VALUES (?, ?, ?, ?, 'queued', '', ?, ?)`,
    )
    .run(
      project.id,
      options.commitSha || null,
      options.commitMessage || null,
      branch,
      trigger,
      createdAt,
    );

  const deploymentId = Number(result.lastInsertRowid);
  const logFile = `logs/deploy-${deploymentId}.log`;
  const image = `${project.imageBase}:v${deploymentId}`;

  db.prepare("UPDATE deployments SET log_file = ?, image = ? WHERE id = ?").run(
    logFile,
    image,
    deploymentId,
  );

  activeProjects.add(project.id);
  const deployment = getDeployment(deploymentId);
  if (!deployment) {
    activeProjects.delete(project.id);
    throw new HttpError(500, "Could not create the deployment record.");
  }

  io.emit("deployment:update", deployment);
  setImmediate(() => {
    void executeDeployment(deploymentId);
  });

  return deployment;
}

async function executeDeployment(deploymentId: number): Promise<void> {
  const deployment = getDeployment(deploymentId);
  if (!deployment) return;

  const project = getProject(deployment.projectId);
  if (!project) {
    activeProjects.delete(deployment.projectId);
    return;
  }

  const projectEnvVars = getProjectEnvVars(project.id);
  const secretValues = buildRedactionList(projectEnvVars.map((entry) => entry.value));
  const logger = createDeploymentLogger(
    deployment,
    projectEnvVars.map((entry) => entry.value),
  );
  const log = logger.log;
  let workspace: string | null = null;

  try {
    db.prepare(
      "UPDATE deployments SET status = 'running', started_at = ?, error = NULL WHERE id = ?",
    ).run(nowIso(), deploymentId);
    broadcastDeployment(deploymentId);

    log("info", "==> [1/7] Preparing deployment");
    log("info", `Project: ${project.name} · Deployment #${deploymentId} · Branch: ${deployment.branch}`);

    const dockerStatus = await getDockerStatus(true);
    if (!dockerStatus.available) {
      throw new Error(
        `Docker daemon is unavailable at ${DOCKER_SOCKET}${dockerStatus.error ? `: ${dockerStatus.error}` : "."}`,
      );
    }
    log(
      "success",
      `Docker daemon connected${dockerStatus.version ? ` (v${dockerStatus.version})` : ""}.`,
    );

    log("info", "==> [2/7] Cloning repository");
    log("info", `Repository: ${project.repoUrl} (${deployment.branch})`);

    const parsedRepo = normalizeGitHubUrl(project.repoUrl);
    if (!parsedRepo) throw new Error("The project has an invalid GitHub repository URL.");

    workspace = path.join(WORKSPACES_DIR, `deploy-${deploymentId}`);
    await fsp.rm(workspace, { recursive: true, force: true });
    await fsp.mkdir(workspace, { recursive: true });

    await runStreamingCommand(
      "git",
      [
        "clone",
        "--depth",
        "1",
        "--branch",
        deployment.branch,
        "--single-branch",
        parsedRepo.repoUrl,
        workspace,
      ],
      {
        cwd: WORKSPACES_DIR,
        log,
        env: { GIT_TERMINAL_PROMPT: "0" },
      },
    );

    let commitSha = deployment.commitSha;
    let commitMessage = deployment.commitMessage;

    try {
      const git = simpleGit({ baseDir: workspace });
      const head = await git.log({ maxCount: 1 });
      if (head.latest) {
        commitSha = head.latest.hash;
        commitMessage = firstLine(head.latest.message);
        log(
          "info",
          `Checked out ${commitSha.slice(0, 7)} — ${commitMessage || "(no commit message)"}.`,
        );
      }
    } catch (error) {
      log("warning", `Could not read git metadata: ${errorMessage(error)}`);
    }

    db.prepare("UPDATE deployments SET commit_sha = ?, commit_message = ? WHERE id = ?").run(
      commitSha || null,
      commitMessage || null,
      deploymentId,
    );
    broadcastDeployment(deploymentId);
    log("success", "Repository cloned.");

    log("info", "==> [3/7] Running tests");
    if (project.testCommand?.trim()) {
      log("info", `Test command: ${project.testCommand}`);
      await runStreamingCommand(project.testCommand, [], {
        cwd: workspace,
        log,
        env: envEntriesToRecord(projectEnvVars),
        shell: true,
      });
      log("success", "Tests passed.");
    } else {
      log("info", "No test command configured — skipping tests.");
    }

    log("info", "==> [4/7] Building Docker image");
    if (projectEnvVars.length > 0) {
      const buildEnvPath = path.join(workspace, ".env.local");
      await fsp.writeFile(buildEnvPath, formatDotEnvLocal(projectEnvVars), {
        encoding: "utf8",
        mode: 0o600,
      });
      await fsp.chmod(buildEnvPath, 0o600).catch(() => undefined);
      log(
        "info",
        `Prepared ${projectEnvVars.length} environment variable(s) in .env.local for build.`,
      );
    }
    const image = deployment.image || `${project.imageBase}:v${deploymentId}`;
    log("info", `docker build -t ${image} .`);
    await runStreamingCommand("docker", ["build", "-t", image, "."], {
      cwd: workspace,
      log,
      env: dockerCliEnv(),
    });

    try {
      await docker.getImage(image).inspect();
      log("success", `Docker image built: ${image}`);
    } catch (error) {
      throw new Error(
        `Docker build reported success but image ${image} was not found: ${dockerErrorMessage(error)}`,
      );
    }

    log("info", "==> [5/7] Pushing image");
    if (project.dockerImage) {
      const pushRef = `${project.dockerImage}:v${deploymentId}`;
      log("info", `Tagging and pushing ${pushRef}`);
      await runStreamingCommand("docker", ["tag", image, pushRef], { cwd: workspace, log });
      await runStreamingCommand("docker", ["push", pushRef], { cwd: workspace, log });
      log("success", `Pushed ${pushRef} to the registry.`);
    } else {
      log("info", "No Docker Hub image configured — skipping push.");
    }

    log("info", "==> [6/7] Stopping previous container");
    await stopProjectContainers(project.id, log);
    db.prepare("UPDATE projects SET current_deployment_id = NULL WHERE id = ?").run(project.id);
    log("success", "Previous container stopped (if any).");

    log("info", "==> [7/7] Starting new container");
    const hostPort = await allocateHostPort();
    let containerId: string;

    try {
      containerId = await startProjectContainer({
        project,
        deploymentId,
        image,
        hostPort,
        containerPort: project.containerPort,
      });
    } finally {
      releaseHostPort(hostPort);
    }

    const finishedAt = nowIso();
    db.prepare(
      `UPDATE deployments
       SET status = 'success', container_id = ?, host_port = ?, finished_at = ?, error = NULL
       WHERE id = ?`,
    ).run(containerId, hostPort, finishedAt, deploymentId);

    db.prepare(
      "UPDATE projects SET current_deployment_id = ?, last_deployed_at = ? WHERE id = ?",
    ).run(deploymentId, finishedAt, project.id);

    log(
      "success",
      `Deployment successful. Container is live on host port ${hostPort} (container port ${project.containerPort}).`,
    );

    createNotification(
      "success",
      "Deployment successful",
      `${project.name} deployed (deployment #${deploymentId}) on port ${hostPort}.`,
      deploymentId,
    );
    io.emit("containers:changed");
    broadcastDeployment(deploymentId);
  } catch (error) {
    const message = redactSecrets(errorMessage(error), secretValues);
    log("error", `Pipeline failed: ${message}`);

    db.prepare(
      "UPDATE deployments SET status = 'failed', error = ?, finished_at = ? WHERE id = ?",
    ).run(message, nowIso(), deploymentId);

    createNotification(
      "error",
      "Deployment failed",
      `${project.name} deployment #${deploymentId} failed: ${truncate(message, 200)}`,
      deploymentId,
    );
    io.emit("containers:changed");
    broadcastDeployment(deploymentId);
    console.error(`[deploy:${deploymentId}] ${message}`);
  } finally {
    activeProjects.delete(project.id);
    await logger.close();

    if (workspace && !KEEP_WORKSPACES) {
      await fsp.rm(workspace, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}

// Routes: projects

app.get("/", (_req, res) => {
  res.json({
    name: "DeployDeck API",
    status: "ok",
    docs: "See README.md for API and setup details.",
    time: nowIso(),
  });
});

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, time: nowIso() });
});

app.get(
  "/api/stats",
  asyncHandler(async (_req, res) => {
    res.json(await buildStats());
  }),
);

app.get("/api/projects", (_req, res) => {
  res.json(listProjects());
});

app.post(
  "/api/projects",
  asyncHandler(async (req, res) => {
    const body = req.body as Record<string, unknown>;
    const name = String(body.name ?? "").trim();

    if (name.length < 2 || name.length > 60) {
      throw new HttpError(400, "Project name must be between 2 and 60 characters.");
    }

    const parsed = normalizeGitHubUrl(String(body.repoUrl ?? ""));
    if (!parsed) {
      throw new HttpError(
        400,
        "Enter a valid GitHub repository URL, for example https://github.com/owner/repo.",
      );
    }

    const branch = normalizeBranch(body.branch);
    const testCommandRaw = String(body.testCommand ?? "").trim();
    if (testCommandRaw.length > 500) {
      throw new HttpError(400, "Test command must be 500 characters or fewer.");
    }

    const dockerImage = normalizeDockerImage(body.dockerImage);
    const containerPortRaw = body.containerPort === undefined ? 3000 : Number(body.containerPort);
    if (
      !Number.isInteger(containerPortRaw) ||
      containerPortRaw < 1 ||
      containerPortRaw > 65535
    ) {
      throw new HttpError(400, "Container port must be an integer between 1 and 65535.");
    }

    const envVars =
      body.envVars !== undefined ? validateAndNormalizeEnvVars(body.envVars) : [];

    const existing = db
      .prepare("SELECT id FROM projects WHERE name = ? COLLATE NOCASE")
      .get(name);
    if (existing) {
      throw new HttpError(409, "A project with that name already exists.");
    }

    const input: CreateProjectInput = {
      name,
      repoUrl: parsed.repoUrl,
      branch,
      testCommand: testCommandRaw || null,
      dockerImage,
      containerPort: containerPortRaw,
      imageBase: uniqueImageBase(name),
    };

    const result = db
      .prepare(
        `INSERT INTO projects
          (name, repo_url, branch, test_command, docker_image, container_port, image_base, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.name,
        input.repoUrl,
        input.branch,
        input.testCommand,
        input.dockerImage,
        input.containerPort,
        input.imageBase,
        nowIso(),
      );

    const project = getProject(Number(result.lastInsertRowid));
    if (!project) throw new HttpError(500, "Project was created but could not be loaded.");

    if (envVars.length > 0) {
      await replaceProjectEnvVars(project.id, envVars);
    }

    res.status(201).json(project);
  }),
);

app.delete(
  "/api/projects/:id",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, "project id");
    const project = getProjectOrThrow(id);

    if (isProjectDeploying(project.id)) {
      throw new HttpError(409, "Wait for the active deployment to finish before deleting this project.");
    }

    try {
      await stopProjectContainers(project.id);
    } catch (error) {
      console.warn(`[project:${id}] container cleanup failed:`, errorMessage(error));
    }

    const artifacts = db
      .prepare("SELECT id, log_file FROM deployments WHERE project_id = ?")
      .all(id) as Array<{ id: number; log_file: string }>;

    db.prepare("DELETE FROM projects WHERE id = ?").run(id);

    await fsp
      .rm(projectEnvFilePath(id), { force: true })
      .catch((error: unknown) =>
        console.warn(`[project:${id}] env file cleanup failed:`, errorMessage(error)),
      );

    // Deployment rows cascade; clean the matching log files and workspaces too.
    for (const artifact of artifacts) {
      if (artifact.log_file) {
        await fsp
          .rm(path.resolve(DATA_DIR, artifact.log_file), { force: true })
          .catch((error: unknown) =>
            console.warn(`[project:${id}] log cleanup failed:`, errorMessage(error)),
          );
      }
      await fsp
        .rm(path.join(WORKSPACES_DIR, `deploy-${artifact.id}`), { recursive: true, force: true })
        .catch((error: unknown) =>
          console.warn(`[project:${id}] workspace cleanup failed:`, errorMessage(error)),
        );
    }

    io.emit("containers:changed");
    res.json({ ok: true, message: `${project.name} deleted.` });
  }),
);

app.get(
  "/api/projects/:id/env",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, "project id");
    getProjectOrThrow(id);
    res.json({ projectId: id, vars: getProjectEnvVars(id) });
  }),
);

app.put(
  "/api/projects/:id/env",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, "project id");
    getProjectOrThrow(id);
    const body = req.body as Record<string, unknown>;
    const vars = validateAndNormalizeEnvVars(body.vars);
    const saved = await replaceProjectEnvVars(id, vars);
    res.json({ projectId: id, vars: saved });
  }),
);

app.get(
  "/api/projects/:id/commits",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, "project id");
    const project = getProjectOrThrow(id);
    const commits = await fetchLatestCommits(project);
    res.json({
      repo: project.repoUrl,
      branch: project.branch,
      commits: commits.commits,
      rateLimitRemaining: commits.rateRemaining,
    });
  }),
);

app.post(
  "/api/projects/:id/deploy",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, "project id");
    const project = getProjectOrThrow(id);
    const body = req.body as Record<string, unknown>;

    const rawSha = String(body.commitSha ?? "").trim();
    const commitSha = /^[a-f0-9]{7,40}$/i.test(rawSha) ? rawSha : null;
    const commitMessage = firstLine(String(body.commitMessage ?? "").trim() || null);

    const deployment = triggerDeployment(project, {
      trigger: "manual",
      commitSha,
      commitMessage,
      branch: project.branch,
    });

    res.status(202).json({ deployment });
  }),
);

// Routes: deployments

app.get("/api/deployments", (req, res) => {
  const requestedLimit = Number(req.query.limit ?? 100);
  const limit = Number.isFinite(requestedLimit)
    ? Math.max(1, Math.min(500, Math.floor(requestedLimit)))
    : 100;

  res.json(listDeployments(limit));
});

app.get(
  "/api/deployments/:id/logs",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, "deployment id");
    const deployment = getDeploymentOrThrow(id);

    const logPath = path.resolve(DATA_DIR, deployment.logFile);
    const allowedPrefix = `${path.resolve(LOGS_DIR)}${path.sep}`;

    if (!logPath.startsWith(allowedPrefix)) {
      throw new HttpError(400, "Invalid log file path.");
    }

    let logs = "";
    let exists = false;

    try {
      logs = await fsp.readFile(logPath, "utf8");
      exists = true;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "ENOENT") {
        throw new HttpError(500, `Could not read the deployment log: ${errorMessage(error)}`);
      }
    }

    res.json({ deployment, logs, exists });
  }),
);

app.post(
  "/api/deployments/:id/rollback",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, "deployment id");
    const source = getDeploymentOrThrow(id);

    if (source.status !== "success") {
      throw new HttpError(400, "Only a successful deployment can be rolled back.");
    }
    if (!source.image) {
      throw new HttpError(400, "This deployment has no saved image tag.");
    }

    const project = getProject(source.projectId);
    if (!project) throw new HttpError(404, "The project for this deployment no longer exists.");
    if (isProjectDeploying(project.id)) {
      throw new HttpError(409, "A deployment is already running for this project.");
    }

    activeProjects.add(project.id);

    try {
      await requireDocker();

      try {
        await docker.getImage(source.image).inspect();
      } catch {
        throw new HttpError(
          409,
          `Image ${source.image} no longer exists on this server. Redeploy that commit to rebuild it.`,
        );
      }

      await stopProjectContainers(project.id);
      db.prepare("UPDATE projects SET current_deployment_id = NULL WHERE id = ?").run(project.id);

      const hostPort = await allocateHostPort();
      let containerId: string;

      try {
        containerId = await startProjectContainer({
          project,
          deploymentId: source.id,
          image: source.image,
          hostPort,
          containerPort: project.containerPort,
        });
      } finally {
        releaseHostPort(hostPort);
      }

      const updatedAt = nowIso();
      db.prepare(
        "UPDATE deployments SET container_id = ?, host_port = ?, error = NULL WHERE id = ?",
      ).run(containerId, hostPort, source.id);
      db.prepare(
        "UPDATE projects SET current_deployment_id = ?, last_deployed_at = ? WHERE id = ?",
      ).run(source.id, updatedAt, project.id);

      createNotification(
        "success",
        "Rollback complete",
        `${project.name} rolled back to deployment #${source.id} on port ${hostPort}.`,
        source.id,
      );

      io.emit("containers:changed");
      const updated = getDeployment(source.id);
      if (updated) io.emit("deployment:update", updated);

      res.json({
        ok: true,
        deployment: updated,
        message: `Rolled back ${project.name} to deployment #${source.id}.`,
      });
    } catch (error) {
      if (error instanceof HttpError) {
        if (error.status >= 500) {
          createNotification(
            "error",
            "Rollback failed",
            `${project.name}: ${truncate(error.message, 200)}`,
            source.id,
          );
        }
        throw error;
      }

      const message = errorMessage(error);
      createNotification(
        "error",
        "Rollback failed",
        `${project.name} rollback to #${source.id} failed: ${truncate(message, 200)}`,
        source.id,
      );
      throw new HttpError(500, `Rollback failed: ${message}`);
    } finally {
      activeProjects.delete(project.id);
    }
  }),
);

// Routes: containers

app.get(
  "/api/containers",
  asyncHandler(async (_req, res) => {
    const status = await getDockerStatus();

    if (!status.available) {
      res.json({
        containers: [],
        dockerAvailable: false,
        error: status.error || "Docker daemon is unreachable.",
      });
      return;
    }

    try {
      const containers = await withTimeout(
        docker.listContainers({ all: true }),
        8_000,
        "Docker container list",
      );

      const serialized = containers
        .map(serializeContainer)
        .sort((a, b) => {
          if (a.state === "running" && b.state !== "running") return -1;
          if (b.state === "running" && a.state !== "running") return 1;
          return b.createdAt.localeCompare(a.createdAt);
        });

      res.json({ containers: serialized, dockerAvailable: true, error: null });
    } catch (error) {
      res.json({
        containers: [],
        dockerAvailable: false,
        error: dockerErrorMessage(error),
      });
    }
  }),
);

function handleContainerAction(
  action: "start" | "stop" | "restart",
): (req: Request, res: Response) => Promise<void> {
  return async (req, res) => {
    await requireDocker();
    const id = String(req.params.id || "");
    if (!/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(id)) {
      throw new HttpError(400, "Invalid container id.");
    }

    const container = docker.getContainer(id);

    try {
      if (action === "start") await container.start();
      if (action === "stop") await container.stop({ t: 10 });
      if (action === "restart") await container.restart({ t: 10 });
    } catch (error) {
      const statusCode = (error as { statusCode?: number }).statusCode;
      if (statusCode === 304) {
        res.json({ ok: true, message: `Container is already ${action === "start" ? "running" : "stopped"}.` });
        return;
      }
      if (statusCode === 404) {
        throw new HttpError(404, `Docker container ${id.slice(0, 12)} was not found.`);
      }
      throw new HttpError(
        502,
        `Docker could not ${action} container ${id.slice(0, 12)}: ${dockerErrorMessage(error)}`,
      );
    }

    io.emit("containers:changed");
    res.json({ ok: true, message: `Container ${id.slice(0, 12)} ${action === "stop" ? "stopped" : `${action}ed`}.` });
  };
}

app.post(
  "/api/containers/:id/start",
  asyncHandler(handleContainerAction("start")),
);
app.post(
  "/api/containers/:id/stop",
  asyncHandler(handleContainerAction("stop")),
);
app.post(
  "/api/containers/:id/restart",
  asyncHandler(handleContainerAction("restart")),
);

app.delete(
  "/api/containers/:id",
  asyncHandler(async (req, res) => {
    await requireDocker();
    const id = String(req.params.id || "");
    if (!/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(id)) {
      throw new HttpError(400, "Invalid container id.");
    }

    try {
      await docker.getContainer(id).remove({ force: true });
    } catch (error) {
      const statusCode = (error as { statusCode?: number }).statusCode;
      if (statusCode === 404) {
        throw new HttpError(404, `Docker container ${id.slice(0, 12)} was not found.`);
      }
      throw new HttpError(
        502,
        `Docker could not remove container ${id.slice(0, 12)}: ${dockerErrorMessage(error)}`,
      );
    }

    db.prepare(
      `UPDATE projects SET current_deployment_id = NULL
       WHERE current_deployment_id IN (SELECT id FROM deployments WHERE container_id = ?)`,
    ).run(id);

    io.emit("containers:changed");
    res.json({ ok: true, message: `Container ${id.slice(0, 12)} deleted.` });
  }),
);

// Routes: notifications / settings

app.get("/api/notifications", (_req, res) => {
  res.json(listNotifications(30));
});

app.post("/api/notifications/read-all", (_req, res) => {
  db.prepare("UPDATE notifications SET read = 1 WHERE read = 0").run();
  res.json({ ok: true });
});

app.post("/api/notifications/:id/read", (req, res) => {
  const id = parseId(req.params.id, "notification id");
  db.prepare("UPDATE notifications SET read = 1 WHERE id = ?").run(id);
  res.json({ ok: true });
});

app.delete("/api/notifications", (_req, res) => {
  db.prepare("DELETE FROM notifications").run();
  io.emit("notifications:cleared");
  res.json({ ok: true });
});

app.get(
  "/api/settings",
  asyncHandler(async (_req, res) => {
    const dockerStatus = await getDockerStatus(true);
    const totalMemory = os.totalmem();

    res.json({
      server: {
        hostname: os.hostname(),
        platform: os.platform(),
        release: os.release(),
        arch: os.arch(),
        cpuCount: os.cpus().length,
        memoryTotal: totalMemory,
        nodeVersion: process.version,
        uptime: Math.round(os.uptime()),
      },
      docker: dockerStatus,
      config: {
        apiPort: PORT,
        bindHost: HOST,
        portRange: [PORT_RANGE_START, PORT_RANGE_END],
        dataDir: DATA_DIR,
        databasePath: DB_PATH,
        logsDir: LOGS_DIR,
        workspacesDir: WORKSPACES_DIR,
        githubTokenConfigured: Boolean(GITHUB_TOKEN),
        webhookSecretConfigured: Boolean(GITHUB_WEBHOOK_SECRET),
        keepWorkspaces: KEEP_WORKSPACES,
      },
    });
  }),
);

// GitHub webhook

app.post(
  "/api/webhooks/github",
  asyncHandler(async (req, res) => {
    if (GITHUB_WEBHOOK_SECRET) {
      const signature = req.get("x-hub-signature-256") || "";
      const rawBody = (req as Request & { rawBody?: Buffer }).rawBody ?? Buffer.from("");
      const digest = `sha256=${crypto
        .createHmac("sha256", GITHUB_WEBHOOK_SECRET)
        .update(rawBody)
        .digest("hex")}`;
      const signatureBuffer = Buffer.from(signature);
      const digestBuffer = Buffer.from(digest);

      if (
        signatureBuffer.length !== digestBuffer.length ||
        !crypto.timingSafeEqual(signatureBuffer, digestBuffer)
      ) {
        throw new HttpError(401, "Invalid GitHub webhook signature.");
      }
    }

    const event = req.get("x-github-event");
    if (event === "ping") {
      res.json({ ok: true, message: "pong" });
      return;
    }
    if (event && event !== "push") {
      res.status(202).json({ ok: true, ignored: true, reason: `Unsupported event: ${event}` });
      return;
    }

    const payload = req.body as GitHubPushPayload;
    const branchRef = payload.ref || "";
    if (payload.deleted || !branchRef.startsWith("refs/heads/")) {
      res.status(202).json({ ok: true, ignored: true, reason: "Not a branch push." });
      return;
    }

    const branch = branchRef.slice("refs/heads/".length);
    const parsed = normalizeGitHubUrl(
      payload.repository?.html_url || payload.repository?.clone_url || "",
    );

    if (!parsed) {
      throw new HttpError(400, "Webhook payload does not include a valid GitHub repository URL.");
    }

    const project = getProjectByRepoUrl(parsed.repoUrl);
    if (!project) {
      throw new HttpError(
        404,
        `No connected project matches ${parsed.owner}/${parsed.repo}. Add the repository in the portal first.`,
      );
    }

    if (project.branch !== branch) {
      res.status(202).json({
        ok: true,
        ignored: true,
        reason: `Push was to "${branch}", but the project tracks "${project.branch}".`,
      });
      return;
    }

    try {
      const deployment = triggerDeployment(project, {
        trigger: "webhook",
        commitSha: payload.head_commit?.id || null,
        commitMessage: firstLine(payload.head_commit?.message),
        branch,
      });

      res.status(202).json({
        ok: true,
        message: `Deployment #${deployment.id} queued for ${project.name}.`,
        deployment,
      });
    } catch (error) {
      if (error instanceof HttpError && error.status === 409) {
        res.status(202).json({ ok: true, ignored: true, reason: error.message });
        return;
      }
      throw error;
    }
  }),
);

// Errors / realtime / startup

app.use("/api", (_req, res) => {
  res.status(404).json({ error: "API route not found." });
});

app.use((error: unknown, req: Request, res: Response, _next: NextFunction) => {
  const status = error instanceof HttpError ? error.status : 500;
  const message = errorMessage(error);

  if (status >= 500) {
    console.error(`[api] ${req.method} ${req.originalUrl}:`, error);
  }

  if (res.headersSent) return;
  res.status(status).json({ error: message || "Unexpected server error." });
});

io.on("connection", (socket) => {
  socket.emit("server:hello", {
    message: "Connected to DeployDeck",
    time: nowIso(),
    dockerSocket: DOCKER_SOCKET,
  });
});

const statsTimer = setInterval(() => {
  if (io.engine.clientsCount === 0) return;
  buildStats()
    .then((stats) => io.emit("stats", stats))
    .catch((error) => console.error("[stats] broadcast failed:", errorMessage(error)));
}, 4_000);
statsTimer.unref();

httpServer.listen(PORT, HOST, () => {
  console.log(`DeployDeck backend listening on http://${HOST}:${PORT}`);
  console.log(`Data: ${DATA_DIR} | Docker: ${DOCKER_SOCKET}`);
});

process.on("unhandledRejection", (reason) => {
  console.error("[unhandledRejection]", reason);
});

process.on("uncaughtException", (error) => {
  console.error("[uncaughtException]", error);
});

function shutdown(signal: string): void {
  console.log(`\n${signal} received, shutting down DeployDeck...`);
  clearInterval(statsTimer);
  httpServer.close(() => {
    try {
      db.close();
    } catch {
      // Ignore database close errors during shutdown.
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 8_000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

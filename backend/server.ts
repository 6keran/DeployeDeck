import "dotenv/config";
import express, { NextFunction, Request, Response } from "express";
import cors from "cors";
import { rateLimit } from "express-rate-limit";
import http from "http";
import dns from "dns";
import os from "os";
import fs from "fs";
import fsp from "fs/promises";
import path from "path";
import net from "net";
import crypto from "crypto";
import { spawn } from "child_process";
import Docker from "dockerode";
import Database from "better-sqlite3";
import bcrypt from "bcryptjs";
import { simpleGit } from "simple-git";
import { Server as SocketIOServer } from "socket.io";
import {
  ensureBuildDockerignore,
  resolveAutoFallbackDockerfile,
  resolveDeploymentDockerfile,
} from "./auto-dockerfile";
import {
  buildPortalPublicUrl,
  buildProjectPublicUrl,
  type CaddyRouteEntry,
  type CaddySyncResult,
  ipToSslipDomain,
  slugifyProjectName,
  syncCaddyRoutes,
} from "./caddy-sync";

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
const GITHUB_CLIENT_ID = (process.env.GITHUB_CLIENT_ID || "").trim();
const GITHUB_CLIENT_SECRET = (process.env.GITHUB_CLIENT_SECRET || "").trim();
const GITHUB_CALLBACK_URL = (process.env.GITHUB_CALLBACK_URL || "").trim();
// Set ENABLE_CADDY=false on hosts without Caddy; the sync is then skipped entirely.
const ENABLE_CADDY = process.env.ENABLE_CADDY !== "false";
const GITHUB_WEBHOOK_SECRET = (process.env.GITHUB_WEBHOOK_SECRET || "").trim();
const KEEP_WORKSPACES = process.env.KEEP_WORKSPACES === "true";
const GITHUB_CACHE_TTL_MS = Number(process.env.GITHUB_CACHE_TTL_MS || 60_000);
const CONFIGURED_BASE_DOMAIN = (process.env.BASE_DOMAIN || "")
  .trim()
  .replace(/^https?:\/\//i, "")
  .replace(/\/+$/, "");
const ENABLE_HTTPS = process.env.ENABLE_HTTPS !== "false";
const CADDY_ADMIN_URL = (process.env.CADDY_ADMIN_URL || "http://127.0.0.1:2019").trim();
const CADDYFILE_PATH = (process.env.CADDYFILE_PATH || "/etc/caddy/Caddyfile").trim();
const CADDY_PORTAL_PORT = Number(process.env.CADDY_PORTAL_PORT || 3000);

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

  CREATE TABLE IF NOT EXISTS project_analytics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    path TEXT NOT NULL,
    method TEXT NOT NULL DEFAULT 'GET',
    status_code INTEGER NOT NULL DEFAULT 200,
    response_time_ms INTEGER NOT NULL DEFAULT 0,
    user_agent TEXT NOT NULL DEFAULT '',
    referrer TEXT NOT NULL DEFAULT '',
    ip_hash TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS project_domains (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    domain TEXT NOT NULL UNIQUE COLLATE NOCASE,
    ssl_enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS notification_webhooks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER,
    name TEXT NOT NULL DEFAULT 'Webhook',
    provider TEXT NOT NULL DEFAULT 'custom',
    url TEXT NOT NULL,
    on_success INTEGER NOT NULL DEFAULT 1,
    on_failure INTEGER NOT NULL DEFAULT 1,
    on_container_stop INTEGER NOT NULL DEFAULT 1,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS github_connections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL DEFAULT 0,
    github_user_id TEXT,
    username TEXT NOT NULL,
    avatar_url TEXT,
    access_token TEXT NOT NULL,
    scope TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(user_id)
  );

  CREATE INDEX IF NOT EXISTS idx_project_analytics_project_time
    ON project_analytics(project_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_project_domains_project
    ON project_domains(project_id);
  CREATE INDEX IF NOT EXISTS idx_notification_webhooks_project
    ON notification_webhooks(project_id);
`);

function ensureColumn(table: string, column: string, definition: string): void {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!columns.some((col) => col.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

ensureColumn("projects", "root_dir", "TEXT NOT NULL DEFAULT '.'");
ensureColumn("projects", "dockerfile_path", "TEXT NOT NULL DEFAULT 'Dockerfile'");
ensureColumn("projects", "host_port", "INTEGER");
ensureColumn("projects", "restart_policy", "TEXT NOT NULL DEFAULT 'unless-stopped'");
ensureColumn("projects", "use_build_cache", "INTEGER NOT NULL DEFAULT 1");
ensureColumn("projects", "webhook_secret", "TEXT");
ensureColumn("projects", "framework", "TEXT");
ensureColumn("projects", "detected_framework", "TEXT");
ensureColumn("projects", "health_check_path", "TEXT NOT NULL DEFAULT '/'");
ensureColumn("projects", "health_check_timeout", "INTEGER NOT NULL DEFAULT 30");
ensureColumn("projects", "custom_dockerfile", "TEXT");
ensureColumn("projects", "slug", "TEXT");
ensureColumn("projects", "public_url", "TEXT");
ensureColumn("projects", "custom_domain", "TEXT");
ensureColumn("projects", "auto_deploy", "INTEGER NOT NULL DEFAULT 1");
ensureColumn("projects", "volumes_json", "TEXT NOT NULL DEFAULT '[]'");
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_projects_slug ON projects(slug);");
db.exec(
  "CREATE UNIQUE INDEX IF NOT EXISTS idx_projects_custom_domain ON projects(custom_domain COLLATE NOCASE) WHERE custom_domain IS NOT NULL AND custom_domain != '';",
);

const missingSecretProjects = db
  .prepare("SELECT id FROM projects WHERE webhook_secret IS NULL OR webhook_secret = ''")
  .all() as Array<{ id: number }>;
for (const row of missingSecretProjects) {
  db.prepare("UPDATE projects SET webhook_secret = ? WHERE id = ?").run(
    crypto.randomBytes(16).toString("hex"),
    row.id,
  );
}

// App / socket / docker

const app = express();
const httpServer = http.createServer(app);
const io = new SocketIOServer(httpServer, {
  cors: { origin: true, credentials: true, methods: ["GET", "POST"] },
});

const docker = new Docker({ socketPath: DOCKER_SOCKET, timeout: 10_000 });

app.use(
  cors({
    origin: true,
    credentials: true,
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
app.set("trust proxy", 1);

// Authentication helpers (env-backed strict ID/password + short-lived HS256 Bearer JWT)

const AUTH_TOKEN_TTL_SECONDS = Math.max(
  60,
  Number.parseInt(process.env.AUTH_TOKEN_TTL_SECONDS || "3600", 10) || 3600,
);
const AUTH_SECRET_FILE = path.join(DATA_DIR, "auth-secret.txt");
const ADMIN_ID = (process.env.ADMIN_ID || process.env.ADMIN_USERNAME || "").trim();
const ADMIN_PASSWORD_ENV = (process.env.ADMIN_PASSWORD || "").trim();
const REGISTRATION_CODE = (process.env.REGISTRATION_CODE || "").trim();
const AUTH_CONFIGURED = Boolean(ADMIN_ID && ADMIN_PASSWORD_ENV);

if (!AUTH_CONFIGURED) {
  console.warn(
    "[auth] ADMIN_ID and/or ADMIN_PASSWORD are not set in .env — env admin login will be disabled until configured.",
  );
}

function loadOrCreateJwtSecret(): string {
  const envSecret = (process.env.JWT_SECRET || "").trim();
  if (envSecret) return envSecret;
  try {
    const existing = fs.readFileSync(AUTH_SECRET_FILE, "utf8").trim();
    if (existing.length >= 32) return existing;
  } catch {
    // Generate once below.
  }
  const generated = crypto.randomBytes(48).toString("hex");
  fs.writeFileSync(AUTH_SECRET_FILE, `${generated}\n`, { encoding: "utf8", mode: 0o600 });
  fs.chmodSync(AUTH_SECRET_FILE, 0o600);
  return generated;
}

const AUTH_JWT_SECRET = loadOrCreateJwtSecret();

interface AuthUser {
  id: number | string;
  username: string;
  role: string;
  createdAt: string;
}

const USERS_ID_IS_INTEGER = (() => {
  const cols = db.prepare("PRAGMA table_info(users)").all() as Array<{ name: string; type: string }>;
  const idCol = cols.find((col) => col.name === "id");
  return Boolean(idCol && /int/i.test(idCol.type || ""));
})();

function githubConnectionUserId(_user?: AuthUser | null): number {
  // All authenticated workspace users share the workspace GitHub OAuth connection.
  return 0;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

function timingSafeTextEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash("sha256").update(a).digest();
  const hashB = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function verifyPassword(password: string, stored: string): boolean {
  if (/^\$2[aby]\$\d{2}\$/.test(stored)) {
    try {
      return bcrypt.compareSync(password, stored);
    } catch {
      return false;
    }
  }
  const parts = stored.split(":");
  if (parts.length === 3 && parts[0] === "scrypt") {
    const [, salt, expectedHex] = parts;
    if (!salt || !expectedHex) return false;
    const expectedBuf = Buffer.from(expectedHex, "hex");
    const actualBuf = crypto.scryptSync(password, salt, expectedBuf.length);
    return actualBuf.length === expectedBuf.length && crypto.timingSafeEqual(actualBuf, expectedBuf);
  }
  return timingSafeTextEqual(password, stored);
}

function authenticateEnvAdmin(idInput: string, password: string): AuthUser | null {
  if (!AUTH_CONFIGURED) {
    return null;
  }
  const normalizedInput = idInput.trim();
  if (
    !normalizedInput ||
    !password ||
    !timingSafeTextEqual(normalizedInput, ADMIN_ID) ||
    !verifyPassword(password, ADMIN_PASSWORD_ENV)
  ) {
    return null;
  }
  return {
    id: 0,
    username: ADMIN_ID,
    role: "admin",
    createdAt: new Date(0).toISOString(),
  };
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function base64UrlDecode(input: string): string {
  const pad = input.length % 4 === 0 ? "" : "=".repeat(4 - (input.length % 4));
  const base64 = input.replace(/-/g, "+").replace(/_/g, "/") + pad;
  return Buffer.from(base64, "base64").toString("utf8");
}

function signJwt(payload: { sub: number | string; username: string; role: string }): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = base64UrlEncode(
    JSON.stringify({
      ...payload,
      iat: nowSec,
      exp: nowSec + AUTH_TOKEN_TTL_SECONDS,
    }),
  );
  const sig = base64UrlEncode(
    crypto.createHmac("sha256", AUTH_JWT_SECRET).update(`${header}.${body}`).digest(),
  );
  return `${header}.${body}.${sig}`;
}

function verifyJwt(token: string): { sub: number | string; username: string; role: string } | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [header, body, sig] = parts;
    const expectedSig = base64UrlEncode(
      crypto.createHmac("sha256", AUTH_JWT_SECRET).update(`${header}.${body}`).digest(),
    );
    const sigBuf = Buffer.from(sig);
    const expectedBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }
    const parsed = JSON.parse(base64UrlDecode(body)) as {
      sub?: number | string;
      username?: string;
      role?: string;
      exp?: number;
    };
    if (
      parsed.sub === undefined ||
      parsed.sub === null ||
      String(parsed.sub).length === 0 ||
      !parsed.exp ||
      parsed.exp <= Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    return {
      sub: typeof parsed.sub === "number" ? parsed.sub : String(parsed.sub),
      username: String(parsed.username || ""),
      role: String(parsed.role || "user"),
    };
  } catch {
    return null;
  }
}

function getAuthenticatedUserFromAuthHeader(
  authHeader: string | undefined,
): AuthUser | null {
  if (!authHeader || !authHeader.toLowerCase().startsWith("bearer ")) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  if (!token) return null;
  const claims = verifyJwt(token);
  if (!claims) return null;
  if (claims.sub === 0 || claims.sub === "0") {
    if (!AUTH_CONFIGURED || !timingSafeTextEqual(claims.username, ADMIN_ID)) {
      return null;
    }
    return {
      id: 0,
      username: ADMIN_ID,
      role: claims.role || "admin",
      createdAt: new Date(0).toISOString(),
    };
  }

  const row = db
    .prepare("SELECT id, username, role, created_at AS createdAt FROM users WHERE id = ?")
    .get(claims.sub) as AuthUser | undefined;
  if (!row || row.username.toLowerCase() !== claims.username.toLowerCase()) {
    return null;
  }
  return row;
}

app.use("/api", (req: Request & { authUser?: AuthUser }, res, next) => {
  if (
    req.method === "OPTIONS" ||
    req.path === "/health" ||
    (req.method === "POST" && (req.path === "/auth/login" || req.path === "/auth/register")) ||
    req.method === "GET" && req.path === "/auth/status" ||
    req.path === "/github/callback" ||
    req.path.startsWith("/webhooks/") ||
    req.path === "/analytics/collect"
  ) {
    next();
    return;
  }

  const user = getAuthenticatedUserFromAuthHeader(req.get("authorization"));
  if (!user) {
    res.status(401).json({
      error: "Unauthorized. Valid Bearer token required.",
    });
    return;
  }
  req.authUser = user;
  next();
});

// Types

type LogLevel = "info" | "stdout" | "stderr" | "success" | "error" | "warning";
type LogFn = (level: LogLevel, message: string) => void;

export interface VolumeMount {
  hostPath: string;
  containerPath: string;
}

interface ProjectRecord {
  id: number;
  name: string;
  repoUrl: string;
  branch: string;
  testCommand: string | null;
  dockerImage: string | null;
  containerPort: number;
  hostPort: number | null;
  rootDir: string;
  dockerfilePath: string;
  restartPolicy: string;
  useBuildCache: boolean;
  autoDeploy: boolean;
  volumes: VolumeMount[];
  webhookSecret: string | null;
  framework: string | null;
  detectedFramework: string | null;
  healthCheckPath: string;
  healthCheckTimeout: number;
  customDockerfile: string | null;
  slug: string;
  publicUrl: string | null;
  customDomain: string | null;
  imageBase: string;
  currentDeploymentId: number | null;
  createdAt: string;
  lastDeployedAt: string | null;
  currentDeploymentStatus: string | null;
  currentDeploymentImage: string | null;
  currentHostPort: number | null;
  currentCommitSha: string | null;
  currentCommitMessage: string | null;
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
  hostPort: number | null;
  rootDir: string;
  dockerfilePath: string;
  restartPolicy: string;
  useBuildCache: boolean;
  autoDeploy: boolean;
  volumes: VolumeMount[];
  webhookSecret: string;
  healthCheckPath: string;
  healthCheckTimeout: number;
  customDockerfile: string | null;
  slug: string;
  customDomain: string | null;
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

const VALID_RESTART_POLICIES = new Set(["unless-stopped", "always", "on-failure", "no"]);

function normalizeRelativeSubpath(
  input: unknown,
  fallback: string,
  label: string,
): string {
  const raw = String(input ?? "")
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "");
  if (!raw || raw === ".") return fallback;
  if (raw.includes("\0") || path.isAbsolute(raw) || /^[A-Za-z]:/.test(raw)) {
    throw new HttpError(400, `${label} must be a relative path inside the repository.`);
  }
  const segments = raw.split("/").filter(Boolean);
  if (segments.some((seg) => seg === "..")) {
    throw new HttpError(400, `${label} cannot contain ".." path traversal.`);
  }
  return segments.join("/");
}

function normalizeHostPort(input: unknown): number | null {
  if (input === undefined || input === null || String(input).trim() === "") return null;
  const parsed = Number(input);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new HttpError(400, "Host port must be empty (auto) or an integer between 1 and 65535.");
  }
  return parsed;
}

function normalizeRestartPolicy(input: unknown): string {
  const value = String(input ?? "unless-stopped").trim().toLowerCase() || "unless-stopped";
  if (!VALID_RESTART_POLICIES.has(value)) {
    throw new HttpError(
      400,
      'Restart policy must be one of "unless-stopped", "always", "on-failure", or "no".',
    );
  }
  return value;
}

function resolveWithin(baseDir: string, relativePath: string, label: string): string {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, relativePath);
  if (
    resolvedTarget !== resolvedBase &&
    !resolvedTarget.startsWith(`${resolvedBase}${path.sep}`)
  ) {
    throw new HttpError(400, `${label} must stay within the cloned repository.`);
  }
  return resolvedTarget;
}

function normalizeCustomDockerfile(input: unknown): string | null {
  if (input === undefined || input === null) return null;
  const normalized = String(input).replace(/\r\n/g, "\n").trim();
  if (!normalized) return null;
  if (normalized.length > 32_000) {
    throw new HttpError(400, "Custom Dockerfile must be 32,000 characters or fewer.");
  }
  return normalized;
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

function uniqueProjectSlug(name: string, excludeProjectId?: number): string {
  const rows = (
    excludeProjectId !== undefined
      ? db
          .prepare("SELECT slug FROM projects WHERE slug IS NOT NULL AND id != ?")
          .all(excludeProjectId)
      : db.prepare("SELECT slug FROM projects WHERE slug IS NOT NULL").all()
  ) as Array<{ slug: string }>;
  const used = new Set<string>(["portal"]);
  for (const row of rows) {
    if (row.slug) used.add(row.slug.toLowerCase());
  }
  const base = slugifyProjectName(name);
  if (!used.has(base)) return base;

  let suffix = 2;
  while (used.has(`${base}-${suffix}`)) suffix += 1;
  return `${base}-${suffix}`;
}

const missingSlugProjects = db
  .prepare("SELECT id, name, image_base FROM projects WHERE slug IS NULL OR slug = ''")
  .all() as Array<{ id: number; name: string; image_base: string }>;
for (const row of missingSlugProjects) {
  const assignedSlug = uniqueProjectSlug(row.image_base || row.name, row.id);
  const initialPublicUrl = CONFIGURED_BASE_DOMAIN
    ? buildProjectPublicUrl(assignedSlug, CONFIGURED_BASE_DOMAIN, ENABLE_HTTPS)
    : null;
  db.prepare("UPDATE projects SET slug = ?, public_url = COALESCE(public_url, ?) WHERE id = ?").run(
    assignedSlug,
    initialPublicUrl,
    row.id,
  );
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
    p.host_port AS hostPort,
    p.root_dir AS rootDir,
    p.dockerfile_path AS dockerfilePath,
    p.restart_policy AS restartPolicy,
    p.use_build_cache AS useBuildCacheRaw,
    p.auto_deploy AS autoDeployRaw,
    p.volumes_json AS volumesJsonRaw,
    p.webhook_secret AS webhookSecret,
    p.framework,
    p.detected_framework AS detectedFramework,
    p.health_check_path AS healthCheckPath,
    p.health_check_timeout AS healthCheckTimeout,
    p.custom_dockerfile AS customDockerfile,
    COALESCE(NULLIF(p.slug, ''), p.image_base) AS slug,
    p.public_url AS publicUrl,
    p.custom_domain AS customDomain,
    p.image_base AS imageBase,
    p.current_deployment_id AS currentDeploymentId,
    p.created_at AS createdAt,
    p.last_deployed_at AS lastDeployedAt,
    d.status AS currentDeploymentStatus,
    d.image AS currentDeploymentImage,
    d.host_port AS currentHostPort,
    d.commit_sha AS currentCommitSha,
    d.commit_message AS currentCommitMessage
  FROM projects p
  LEFT JOIN deployments d ON d.id = p.current_deployment_id
`;

function parseVolumesJson(raw: string | null | undefined): VolumeMount[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is VolumeMount =>
          Boolean(item) &&
          typeof item === "object" &&
          typeof (item as VolumeMount).hostPath === "string" &&
          typeof (item as VolumeMount).containerPath === "string",
      )
      .map((item) => ({
        hostPath: item.hostPath.trim(),
        containerPath: item.containerPath.trim(),
      }))
      .filter((item) => item.hostPath.length > 0 && item.containerPath.length > 0);
  } catch {
    return [];
  }
}

function normalizeVolumeMounts(raw: unknown): VolumeMount[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw new HttpError(400, "Volumes must be an array of { hostPath, containerPath } entries.");
  }
  const seenContainerPaths = new Set<string>();
  const normalized: VolumeMount[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") {
      throw new HttpError(400, "Each volume mount must have hostPath and containerPath.");
    }
    const row = item as Record<string, unknown>;
    const hostPath = String(row.hostPath ?? "").trim();
    const containerPath = String(row.containerPath ?? "").trim();
    if (!hostPath && !containerPath) continue;
    if (!hostPath || !containerPath) {
      throw new HttpError(400, "Both hostPath and containerPath are required for each volume mount.");
    }
    if (/[\r\n\0:]/.test(hostPath) || /[\r\n\0:]/.test(containerPath)) {
      throw new HttpError(400, "Volume paths cannot contain ':', newlines, or null characters.");
    }
    if (!containerPath.startsWith("/")) {
      throw new HttpError(
        400,
        `Container path "${containerPath}" must be an absolute path (e.g. /app/data).`,
      );
    }
    if (seenContainerPaths.has(containerPath)) {
      throw new HttpError(400, `Duplicate container volume path "${containerPath}".`);
    }
    seenContainerPaths.add(containerPath);
    normalized.push({ hostPath, containerPath });
  }
  return normalized;
}

interface RawProjectRow extends Omit<ProjectRecord, "useBuildCache" | "autoDeploy" | "volumes"> {
  useBuildCacheRaw?: number | boolean | null;
  autoDeployRaw?: number | boolean | null;
  volumesJsonRaw?: string | null;
}

function hydrateProjectRow(row: RawProjectRow): ProjectRecord {
  const { useBuildCacheRaw, autoDeployRaw, volumesJsonRaw, ...rest } = row;
  return {
    ...rest,
    rootDir: rest.rootDir || ".",
    dockerfilePath: rest.dockerfilePath || "Dockerfile",
    restartPolicy: rest.restartPolicy || "unless-stopped",
    hostPort: rest.hostPort ?? null,
    webhookSecret: rest.webhookSecret ?? null,
    framework: rest.detectedFramework ?? rest.framework ?? null,
    detectedFramework: rest.detectedFramework ?? rest.framework ?? null,
    healthCheckPath: rest.healthCheckPath || "/",
    healthCheckTimeout: Number(rest.healthCheckTimeout) || 30,
    customDockerfile: rest.customDockerfile ?? null,
    slug: slugifyProjectName(rest.slug || rest.imageBase || rest.name),
    customDomain: rest.customDomain ? String(rest.customDomain).trim().toLowerCase() || null : null,
    publicUrl:
      (rest.customDomain
        ? `${ENABLE_HTTPS ? "https" : "http"}://${String(rest.customDomain).trim().toLowerCase()}`
        : null) ||
      rest.publicUrl ||
      (CONFIGURED_BASE_DOMAIN
        ? buildProjectPublicUrl(
            slugifyProjectName(rest.slug || rest.imageBase || rest.name),
            CONFIGURED_BASE_DOMAIN,
            ENABLE_HTTPS,
          )
        : cachedPublicIp?.ip
          ? buildProjectPublicUrl(
              slugifyProjectName(rest.slug || rest.imageBase || rest.name),
              ipToSslipDomain(cachedPublicIp.ip),
              ENABLE_HTTPS,
            )
          : null),
    useBuildCache: useBuildCacheRaw === undefined || useBuildCacheRaw === null ? true : Boolean(useBuildCacheRaw),
    autoDeploy: autoDeployRaw === undefined || autoDeployRaw === null ? true : Boolean(autoDeployRaw),
    volumes: parseVolumesJson(volumesJsonRaw),
  };
}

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
  const rows = db
    .prepare(`${PROJECT_SELECT} ORDER BY p.created_at DESC, p.id DESC`)
    .all() as RawProjectRow[];
  return rows.map(hydrateProjectRow);
}

function getProject(id: number): ProjectRecord | undefined {
  const row = db.prepare(`${PROJECT_SELECT} WHERE p.id = ?`).get(id) as RawProjectRow | undefined;
  return row ? hydrateProjectRow(row) : undefined;
}

function getProjectByRepoUrl(repoUrl: string): ProjectRecord | undefined {
  const row = db
    .prepare(`${PROJECT_SELECT} WHERE lower(p.repo_url) = lower(?) LIMIT 1`)
    .get(repoUrl) as RawProjectRow | undefined;
  return row ? hydrateProjectRow(row) : undefined;
}

function getProjectBySlugOrId(slug: string): ProjectRecord | undefined {
  const trimmed = slug.trim();
  if (!trimmed) return undefined;
  if (/^\d+$/.test(trimmed)) {
    const byId = getProject(Number(trimmed));
    if (byId) return byId;
  }
  const row = db
    .prepare(`${PROJECT_SELECT} WHERE lower(p.slug) = lower(?) OR lower(p.image_base) = lower(?) LIMIT 1`)
    .get(trimmed, trimmed) as RawProjectRow | undefined;
  return row ? hydrateProjectRow(row) : undefined;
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
  const ghToken = getGitHubAccessToken();
  if (ghToken) headers.Authorization = `Bearer ${ghToken}`;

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

  let diskTotal: number | null = null;
  let diskUsed: number | null = null;
  let diskFree: number | null = null;
  let diskUsage: number | null = null;

  try {
    if (typeof fs.statfsSync === "function") {
      const statfs = fs.statfsSync(DATA_DIR);
      const bsize = Number(statfs.bsize || 0);
      const blocks = Number(statfs.blocks || 0);
      const bavail = Number(statfs.bavail ?? statfs.bfree ?? 0);
      if (bsize > 0 && blocks > 0) {
        diskTotal = bsize * blocks;
        diskFree = bsize * Math.max(0, bavail);
        diskUsed = Math.max(0, diskTotal - diskFree);
        diskUsage = round((diskUsed / diskTotal) * 100, 1);
      }
    }
  } catch {
    // Disk telemetry is optional when statfsSync is unsupported.
  }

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
    diskTotal,
    diskUsed,
    diskFree,
    diskUsage,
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

async function allocateHostPort(preferredPort?: number | null): Promise<number> {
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

  if (preferredPort !== undefined && preferredPort !== null) {
    if (usedPorts.has(preferredPort) || reservedPorts.has(preferredPort) || !(await isPortBindable(preferredPort))) {
      throw new Error(
        `Configured host port ${preferredPort} is already in use. Choose another host port or switch back to auto-assign.`,
      );
    }
    reservedPorts.add(preferredPort);
    return preferredPort;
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

function normalizeHealthCheckPath(input: unknown): string {
  const raw = String(input ?? "/").trim() || "/";
  const normalized = raw.startsWith("/") ? raw : `/${raw}`;
  if (normalized.length > 200 || /[\r\n\0]/.test(normalized)) {
    throw new HttpError(400, "Invalid health check path.");
  }
  return normalized;
}

function normalizeHealthCheckTimeout(input: unknown): number {
  if (input === undefined || input === null || String(input).trim() === "") return 30;
  const parsed = Number(input);
  if (!Number.isInteger(parsed) || parsed < 5 || parsed > 300) {
    throw new HttpError(400, "Health check timeout must be an integer between 5 and 300 seconds.");
  }
  return parsed;
}

function normalizeDomainName(input: unknown): string {
  const raw = String(input ?? "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/:\d+$/, "");
  if (
    !raw ||
    raw.length > 253 ||
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(raw)
  ) {
    throw new HttpError(400, "Enter a valid domain name such as aruu.duckdns.org.");
  }
  return raw;
}

function normalizeOptionalCustomDomain(input: unknown): string | null {
  if (input === undefined || input === null) return null;
  const trimmed = String(input).trim();
  if (!trimmed) return null;
  return normalizeDomainName(trimmed);
}

async function assertCustomDomainAvailable(
  domain: string,
  excludeProjectId?: number,
): Promise<void> {
  const baseDomain = await resolveBaseDomain();
  if (
    domain.toLowerCase() === baseDomain.toLowerCase() ||
    domain.toLowerCase() === `portal.${baseDomain}`.toLowerCase()
  ) {
    throw new HttpError(409, `Domain ${domain} is reserved for the DeployDeck portal.`);
  }

  const clashProject = (
    excludeProjectId !== undefined
      ? db
          .prepare(
            "SELECT id, name FROM projects WHERE custom_domain = ? COLLATE NOCASE AND id != ? LIMIT 1",
          )
          .get(domain, excludeProjectId)
      : db
          .prepare("SELECT id, name FROM projects WHERE custom_domain = ? COLLATE NOCASE LIMIT 1")
          .get(domain)
  ) as { id: number; name: string } | undefined;

  if (clashProject) {
    throw new HttpError(
      409,
      `Custom domain "${domain}" is already used by project "${clashProject.name}".`,
    );
  }

  const clashExtra = (
    excludeProjectId !== undefined
      ? db
          .prepare(
            "SELECT project_id AS projectId FROM project_domains WHERE domain = ? COLLATE NOCASE AND project_id != ? LIMIT 1",
          )
          .get(domain, excludeProjectId)
      : db
          .prepare("SELECT project_id AS projectId FROM project_domains WHERE domain = ? COLLATE NOCASE LIMIT 1")
          .get(domain)
  ) as { projectId: number } | undefined;

  if (clashExtra) {
    throw new HttpError(409, `Domain "${domain}" is already assigned to another project.`);
  }
}

function resolveProjectLivePublicUrl(
  slug: string,
  customDomain: string | null | undefined,
  baseDomain: string,
): string {
  const scheme = ENABLE_HTTPS ? "https" : "http";
  if (customDomain && customDomain.trim()) {
    return `${scheme}://${customDomain.trim().toLowerCase()}`;
  }
  return buildProjectPublicUrl(slug, baseDomain, ENABLE_HTTPS);
}

function normalizeWebhookProvider(input: unknown, url: string): "discord" | "slack" | "custom" {
  const explicit = String(input ?? "").trim().toLowerCase();
  if (explicit === "discord" || explicit === "slack" || explicit === "custom") {
    return explicit;
  }
  const lower = url.toLowerCase();
  if (lower.includes("discord.com/api/webhooks") || lower.includes("discordapp.com/api/webhooks")) {
    return "discord";
  }
  if (lower.includes("hooks.slack.com")) {
    return "slack";
  }
  return "custom";
}

function validateWebhookUrl(input: unknown): string {
  const raw = String(input ?? "").trim();
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("Invalid protocol");
    }
    return parsed.toString();
  } catch {
    throw new HttpError(400, "Webhook URL must be a valid http:// or https:// URL.");
  }
}

function isValidHostnameChar(value: string): boolean {
  return /^[A-Za-z0-9._-]+$/.test(value);
}

let cachedPublicIp: { at: number; ip: string | null } | null = null;

async function getServerPublicIp(): Promise<string | null> {
  if (cachedPublicIp && Date.now() - cachedPublicIp.at < 300_000) {
    return cachedPublicIp.ip;
  }
  let ip: string | null = null;
  try {
    const res = await fetch("https://api.ipify.org", { signal: AbortSignal.timeout(3_500) });
    if (res.ok) {
      const text = (await res.text()).trim();
      if (/^[0-9a-fA-F:.]+$/.test(text)) ip = text;
    }
  } catch {
    // Fall back to external OS interface below if offline.
  }
  if (!ip) {
    const nets = os.networkInterfaces();
    for (const entries of Object.values(nets)) {
      for (const entry of entries || []) {
        if (!entry.internal && entry.family === "IPv4") {
          ip = entry.address;
          break;
        }
      }
      if (ip) break;
    }
  }
  cachedPublicIp = { at: Date.now(), ip };
  return ip;
}

let cachedResolvedBaseDomain: string | null = CONFIGURED_BASE_DOMAIN || null;
let caddySyncQueue: Promise<{ result: CaddySyncResult; baseDomain: string }> = Promise.resolve({
  result: {
    ok: false,
    method: "skipped",
    baseDomain: CONFIGURED_BASE_DOMAIN || "127-0-0-1.sslip.io",
    enableHttps: ENABLE_HTTPS,
    caddyfilePath: CADDYFILE_PATH,
    routeCount: 0,
    message: "Initial state",
  },
  baseDomain: CONFIGURED_BASE_DOMAIN || "127-0-0-1.sslip.io",
});

async function resolveBaseDomain(): Promise<string> {
  if (CONFIGURED_BASE_DOMAIN) return CONFIGURED_BASE_DOMAIN;
  if (cachedResolvedBaseDomain) return cachedResolvedBaseDomain;
  const ip = await getServerPublicIp();
  cachedResolvedBaseDomain = ipToSslipDomain(ip);
  return cachedResolvedBaseDomain;
}

async function collectActiveCaddyRoutes(): Promise<CaddyRouteEntry[]> {
  const rows = db
    .prepare(
      `SELECT
         p.id AS projectId,
         COALESCE(NULLIF(p.slug, ''), p.image_base) AS slug,
         p.custom_domain AS customDomain,
         d.host_port AS hostPort
       FROM projects p
       JOIN deployments d ON d.id = p.current_deployment_id
       WHERE d.status = 'success' AND d.host_port IS NOT NULL`,
    )
    .all() as Array<{
    projectId: number;
    slug: string;
    customDomain: string | null;
    hostPort: number;
  }>;

  const stoppedProjectIds = new Set<number>();
  try {
    const dockerStatus = await getDockerStatus();
    if (dockerStatus.available) {
      const containers = await docker.listContainers({
        all: true,
        filters: { label: ["devportal.managed=true"] },
      });
      const stateByProject = new Map<number, string>();
      for (const c of containers) {
        const pid = Number(c.Labels?.["devportal.project"]);
        if (!Number.isInteger(pid) || pid <= 0) continue;
        if (c.State === "running") {
          stateByProject.set(pid, "running");
        } else if (!stateByProject.has(pid)) {
          stateByProject.set(pid, c.State);
        }
      }
      for (const [pid, state] of stateByProject) {
        if (state !== "running") stoppedProjectIds.add(pid);
      }
    }
  } catch {
    // Ignore Docker inspection failure and keep deployed routes.
  }

  const domainRows = db
    .prepare("SELECT project_id AS projectId, domain FROM project_domains")
    .all() as Array<{ projectId: number; domain: string }>;
  const customDomainMap = new Map<number, string[]>();
  for (const row of domainRows) {
    const existing = customDomainMap.get(row.projectId) || [];
    existing.push(row.domain);
    customDomainMap.set(row.projectId, existing);
  }

  return rows
    .filter((row) => !stoppedProjectIds.has(row.projectId))
    .map((row) => {
      const mergedCustom = [...(customDomainMap.get(row.projectId) || [])];
      if (row.customDomain?.trim()) {
        const normalized = row.customDomain.trim().toLowerCase();
        if (!mergedCustom.some((d) => d.toLowerCase() === normalized)) {
          mergedCustom.unshift(normalized);
        }
      }
      return {
        projectId: row.projectId,
        slug: slugifyProjectName(row.slug),
        hostPort: row.hostPort,
        customDomains: mergedCustom,
      };
    });
}

function runCaddySync(logFn?: LogFn): Promise<{ result: CaddySyncResult; baseDomain: string }> {
  caddySyncQueue = caddySyncQueue
    .catch(() => undefined)
    .then(async () => {
      if (!ENABLE_CADDY) {
        const skippedDomain = CONFIGURED_BASE_DOMAIN || "";
        return {
          result: {
            ok: true,
            method: "skipped" as const,
            baseDomain: skippedDomain,
            enableHttps: ENABLE_HTTPS,
            caddyfilePath: CADDYFILE_PATH,
            routeCount: 0,
            message: "Caddy sync disabled (ENABLE_CADDY=false)",
          },
          baseDomain: skippedDomain,
        };
      }
      try {
        const baseDomain = await resolveBaseDomain();
        const allProjects = db
          .prepare("SELECT id, name, slug, custom_domain AS customDomain, image_base FROM projects")
          .all() as Array<{
          id: number;
          name: string;
          slug: string | null;
          customDomain: string | null;
          image_base: string;
        }>;
        for (const row of allProjects) {
          const cleanSlug = slugifyProjectName(row.slug || row.image_base || row.name);
          const publicUrl = resolveProjectLivePublicUrl(cleanSlug, row.customDomain, baseDomain);
          db.prepare("UPDATE projects SET slug = ?, public_url = ? WHERE id = ?").run(
            cleanSlug,
            publicUrl,
            row.id,
          );
        }

        const routes = await collectActiveCaddyRoutes();
        const result = await syncCaddyRoutes({
          baseDomain,
          enableHttps: ENABLE_HTTPS,
          portalPort: CADDY_PORTAL_PORT,
          apiPort: PORT,
          caddyAdminUrl: CADDY_ADMIN_URL,
          caddyfilePath: CADDYFILE_PATH,
          backupCaddyfilePath: path.join(DATA_DIR, "Caddyfile"),
          routes,
        });

        if (logFn) {
          logFn(result.ok ? "info" : "warning", `[caddy] ${result.message}`);
        } else if (!result.ok) {
          console.warn(`[caddy] ${result.message}`);
        }
        return { result, baseDomain };
      } catch (err) {
        const msg = `Caddy route sync error: ${errorMessage(err)}`;
        logFn?.("error", `[caddy] ${msg}`);
        console.error(`[caddy] ${msg}`);
        const fallbackDomain = cachedResolvedBaseDomain || CONFIGURED_BASE_DOMAIN || "127-0-0-1.sslip.io";
        return {
          result: {
            ok: false,
            method: "skipped",
            baseDomain: fallbackDomain,
            enableHttps: ENABLE_HTTPS,
            caddyfilePath: CADDYFILE_PATH,
            routeCount: 0,
            message: msg,
          },
          baseDomain: fallbackDomain,
        };
      }
    });

  return caddySyncQueue;
}

interface NotificationWebhookRow {
  id: number;
  projectId: number | null;
  name: string;
  provider: string;
  url: string;
  onSuccess: number;
  onFailure: number;
  onContainerStop: number;
  enabled: number;
  createdAt: string;
  updatedAt: string;
}

function serializeNotificationWebhook(row: NotificationWebhookRow) {
  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    provider: row.provider,
    url: row.url,
    onSuccess: Boolean(row.onSuccess),
    onFailure: Boolean(row.onFailure),
    onContainerStop: Boolean(row.onContainerStop),
    enabled: Boolean(row.enabled),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function formatWebhookPayload(
  provider: string,
  event: "success" | "failure" | "container_stop" | "test",
  ctx: {
    projectName: string;
    branch?: string;
    commitMessage?: string | null;
    commitSha?: string | null;
    status: string;
    duration?: string;
    liveUrl?: string | null;
    details?: string;
  },
) {
  const title =
    event === "success"
      ? `Deployment succeeded: ${ctx.projectName}`
      : event === "failure"
        ? `Deployment failed: ${ctx.projectName}`
        : event === "container_stop"
          ? `Container stopped: ${ctx.projectName}`
          : `Test notification: ${ctx.projectName}`;

  const color =
    event === "success" ? 0xa3e635 : event === "failure" ? 0xf87171 : event === "container_stop" ? 0xfbbf24 : 0x60a5fa;

  const summaryLines = [
    `Project: ${ctx.projectName}`,
    ctx.branch ? `Branch: ${ctx.branch}` : null,
    ctx.commitSha ? `Commit: ${ctx.commitSha.slice(0, 7)}${ctx.commitMessage ? ` — ${ctx.commitMessage}` : ""}` : ctx.commitMessage ? `Commit: ${ctx.commitMessage}` : null,
    `Status: ${ctx.status}`,
    ctx.duration ? `Duration: ${ctx.duration}` : null,
    ctx.liveUrl ? `URL: ${ctx.liveUrl}` : null,
    ctx.details ? `Details: ${ctx.details}` : null,
  ].filter(Boolean);

  if (provider === "discord") {
    const fields = [
      { name: "Project", value: ctx.projectName, inline: true },
      { name: "Status", value: ctx.status, inline: true },
      ...(ctx.branch ? [{ name: "Branch", value: ctx.branch, inline: true }] : []),
      ...(ctx.duration ? [{ name: "Duration", value: ctx.duration, inline: true }] : []),
      ...(ctx.commitMessage ? [{ name: "Commit", value: truncate(ctx.commitMessage, 140), inline: false }] : []),
      ...(ctx.liveUrl ? [{ name: "Live URL", value: ctx.liveUrl, inline: false }] : []),
      ...(ctx.details ? [{ name: "Details", value: truncate(ctx.details, 250), inline: false }] : []),
    ];
    return {
      username: "DeployDeck",
      embeds: [
        {
          title,
          color,
          fields,
          timestamp: nowIso(),
        },
      ],
    };
  }

  if (provider === "slack") {
    return {
      text: `${title}\n${summaryLines.join(" | ")}`,
    };
  }

  return {
    event,
    project: ctx.projectName,
    branch: ctx.branch ?? null,
    commitSha: ctx.commitSha ?? null,
    commitMessage: ctx.commitMessage ?? null,
    status: ctx.status,
    duration: ctx.duration ?? null,
    url: ctx.liveUrl ?? null,
    details: ctx.details ?? null,
    timestamp: nowIso(),
  };
}

async function sendWebhookToTarget(
  webhook: ReturnType<typeof serializeNotificationWebhook>,
  event: "success" | "failure" | "container_stop" | "test",
  ctx: Parameters<typeof formatWebhookPayload>[2],
): Promise<{ ok: boolean; statusCode: number; error?: string }> {
  try {
    const body = formatWebhookPayload(webhook.provider, event, ctx);
    const res = await fetch(webhook.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(6_000),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      return {
        ok: false,
        statusCode: res.status,
        error: `HTTP ${res.status}${txt ? `: ${truncate(txt, 140)}` : ""}`,
      };
    }
    return { ok: true, statusCode: res.status };
  } catch (error) {
    return { ok: false, statusCode: 0, error: errorMessage(error) };
  }
}

function dispatchNotificationWebhooks(
  event: "success" | "failure" | "container_stop",
  projectId: number,
  ctx: Parameters<typeof formatWebhookPayload>[2],
): void {
  const column =
    event === "success" ? "on_success" : event === "failure" ? "on_failure" : "on_container_stop";
  const rows = db
    .prepare(
      `SELECT id, project_id AS projectId, name, provider, url,
              on_success AS onSuccess, on_failure AS onFailure,
              on_container_stop AS onContainerStop, enabled,
              created_at AS createdAt, updated_at AS updatedAt
       FROM notification_webhooks
       WHERE enabled = 1 AND ${column} = 1 AND (project_id IS NULL OR project_id = ?)`,
    )
    .all(projectId) as NotificationWebhookRow[];

  for (const row of rows) {
    const webhook = serializeNotificationWebhook(row);
    void sendWebhookToTarget(webhook, event, ctx).catch(() => undefined);
  }
}

function probeHttpStatus(
  hostPort: number,
  healthPath: string,
  hostHeader?: string,
): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = http.get(
      {
        hostname: "127.0.0.1",
        port: hostPort,
        path: healthPath,
        timeout: 3_000,
        ...(hostHeader ? { headers: { Host: hostHeader } } : {}),
      },
      (res) => {
        res.resume();
        resolve(res.statusCode || 0);
      },
    );
    req.on("timeout", () => {
      req.destroy(new Error("Health probe timed out"));
    });
    req.on("error", reject);
  });
}

async function waitForContainerHealth(options: {
  containerId: string;
  hostPort: number;
  healthPath: string;
  hostHeader?: string;
  timeoutSeconds: number;
  log: LogFn;
}): Promise<void> {
  const { containerId, hostPort, healthPath, hostHeader, timeoutSeconds, log } = options;
  const deadline = Date.now() + timeoutSeconds * 1000;
  let lastReason = "no response yet";

  log(
    "info",
    `Health check polling http://127.0.0.1:${hostPort}${healthPath}${hostHeader ? ` (Host: ${hostHeader})` : ""} (timeout ${timeoutSeconds}s)...`,
  );

  while (Date.now() < deadline) {
    try {
      const inspected = await docker.getContainer(containerId).inspect();
      if (!inspected.State?.Running) {
        throw new Error(
          `Container exited prematurely with code ${inspected.State?.ExitCode ?? "unknown"}.`,
        );
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes("exited prematurely")) {
        throw error;
      }
    }

    try {
      const status = await probeHttpStatus(hostPort, healthPath, hostHeader);
      if (status >= 100 && status < 500) {
        log("success", `Health check passed (HTTP ${status}).`);
        return;
      }
      lastReason = `HTTP ${status}`;
    } catch (error) {
      lastReason = errorMessage(error);
    }

    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }

  throw new Error(
    `Health check failed after ${timeoutSeconds}s on ${healthPath} (${lastReason}).`,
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
  let result = text.replace(/https:\/\/[^@\s"'`]+@github\.com\//gi, "https://github.com/");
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
  const restartPolicy = project.restartPolicy || "unless-stopped";
  const userKeys = new Set(envVars.map((entry) => entry.key));
  const baseDomain = await resolveBaseDomain();
  const cleanSlug = slugifyProjectName(project.slug || project.imageBase || project.name);
  const subdomainHost = `${cleanSlug}.${baseDomain}`;
  const externalHostname = project.customDomain || subdomainHost;
  const publicUrl = resolveProjectLivePublicUrl(cleanSlug, project.customDomain, baseDomain);
  const allowedHosts = project.customDomain
    ? `${project.customDomain},${subdomainHost},127.0.0.1,localhost`
    : `${subdomainHost},127.0.0.1,localhost`;

  const defaultEnvMap: Record<string, string> = {
    NODE_ENV: "production",
    PORT: String(containerPort),
    HOST: "0.0.0.0",
    RENDER_EXTERNAL_HOSTNAME: externalHostname,
    PUBLIC_URL: publicUrl,
    ALLOWED_HOSTS: allowedHosts,
  };
  const defaultEnvArgs: string[] = [];
  for (const [key, value] of Object.entries(defaultEnvMap)) {
    if (!userKeys.has(key)) {
      defaultEnvArgs.push("-e", `${key}=${value}`);
    }
  }

  const volumeArgs: string[] = [];
  for (const vol of project.volumes || []) {
    if (vol.hostPath.startsWith("/")) {
      await fsp.mkdir(vol.hostPath, { recursive: true }).catch(() => undefined);
    }
    volumeArgs.push("-v", `${vol.hostPath}:${vol.containerPath}`);
  }

  const containerId = await runDockerCliCapture([
    "run",
    "-d",
    "--name",
    containerName,
    "--restart",
    restartPolicy,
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
    ...volumeArgs,
    ...defaultEnvArgs,
    "--env-file",
    envFilePath,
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
const deploymentBuildOptions = new Map<number, { noCache: boolean }>();

async function findProjectContainerInfo(
  projectId: number,
  preferredContainerId?: string | null,
): Promise<Docker.ContainerInfo | null> {
  try {
    const list = await docker.listContainers({
      all: true,
      filters: { label: [`devportal.project=${projectId}`] },
    });
    if (list.length === 0) return null;
    if (preferredContainerId) {
      const exact = list.find((c) => c.Id === preferredContainerId || c.Id.startsWith(preferredContainerId));
      if (exact) return exact;
    }
    const running = list.find((c) => c.State === "running");
    return running ?? list.sort((a, b) => b.Created - a.Created)[0] ?? null;
  } catch {
    return null;
  }
}

async function fetchContainerStats(containerId: string): Promise<{
  cpuPerc: string;
  memUsage: string;
  memPerc: string;
  netIo: string;
  blockIo: string;
  pids: string;
  cpuPercent: number;
  memPercent: number;
} | null> {
  try {
    const raw = await withTimeout(
      runDockerCliCapture(["stats", "--no-stream", "--format", "{{json .}}", containerId]),
      5_000,
      "Docker stats",
    );
    const first = raw.split(/\r?\n/).find((line) => line.trim().startsWith("{"));
    if (!first) return null;
    const parsed = JSON.parse(first) as Record<string, string>;
    const cpuPerc = parsed.CPUPerc || "0.00%";
    const memPerc = parsed.MemPerc || "0.00%";
    return {
      cpuPerc,
      memUsage: parsed.MemUsage || "0B / 0B",
      memPerc,
      netIo: parsed.NetIO || "0B / 0B",
      blockIo: parsed.BlockIO || "0B / 0B",
      pids: parsed.PIDs || "0",
      cpuPercent: Number.parseFloat(cpuPerc) || 0,
      memPercent: Number.parseFloat(memPerc) || 0,
    };
  } catch {
    return null;
  }
}

function captureDockerLogs(
  containerId: string,
  tail: number,
  secretValues: string[],
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "docker",
      ["logs", "--timestamps", "--tail", String(tail), containerId],
      { env: dockerCliEnv(), windowsHide: true },
    );
    let output = "";
    let errText = "";
    const append = (chunk: Buffer | string) => {
      output += chunk.toString();
      if (output.length > 1_000_000) {
        output = output.slice(-1_000_000);
      }
    };
    child.stdout?.on("data", append);
    child.stderr?.on("data", (chunk: Buffer | string) => {
      const text = chunk.toString();
      errText += text;
      append(text);
    });
    child.on("error", (error) => reject(error));
    child.on("close", (code) => {
      if (code === 0 || output.length > 0) {
        resolve(redactSecrets(stripAnsi(output), secretValues));
      } else {
        reject(new Error(errText.trim() || `docker logs exited with code ${code ?? "unknown"}.`));
      }
    });
  });
}

function triggerDeployment(
  project: ProjectRecord,
  options: {
    trigger?: "manual" | "webhook";
    commitSha?: string | null;
    commitMessage?: string | null;
    branch?: string;
    noCache?: boolean;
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
  deploymentBuildOptions.set(deploymentId, { noCache: Boolean(options.noCache) });
  const deployment = getDeployment(deploymentId);
  if (!deployment) {
    activeProjects.delete(project.id);
    deploymentBuildOptions.delete(deploymentId);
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
  const ghToken = getGitHubAccessToken();
  const rawSecrets = [
    ...projectEnvVars.map((entry) => entry.value),
    ...(ghToken ? [ghToken] : []),
  ];
  const secretValues = buildRedactionList(rawSecrets);
  const logger = createDeploymentLogger(deployment, rawSecrets);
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

    const requestedBranch = (deployment.branch || "").trim();
    log("info", "==> [2/7] Cloning repository");
    log(
      "info",
      `Repository: ${project.repoUrl} (${requestedBranch ? `branch ${requestedBranch}` : "default branch"})`,
    );

    const parsedRepo = normalizeGitHubUrl(project.repoUrl);
    if (!parsedRepo) throw new Error("The project has an invalid GitHub repository URL.");

    const cloneRepoUrl = ghToken
      ? `https://x-access-token:${ghToken}@github.com/${parsedRepo.owner}/${parsedRepo.repo}.git`
      : parsedRepo.repoUrl;

    workspace = path.join(WORKSPACES_DIR, `deploy-${deploymentId}`);
    await fsp.rm(workspace, { recursive: true, force: true });
    await fsp.mkdir(workspace, { recursive: true });

    const cloneDefaultBranch = async () => {
      await fsp.rm(workspace!, { recursive: true, force: true });
      await fsp.mkdir(workspace!, { recursive: true });
      await runStreamingCommand("git", ["clone", "--depth", "1", cloneRepoUrl, workspace!], {
        cwd: WORKSPACES_DIR,
        log,
        env: { GIT_TERMINAL_PROMPT: "0" },
      });
    };

    if (!requestedBranch) {
      await cloneDefaultBranch();
    } else {
      try {
        await runStreamingCommand(
          "git",
          [
            "clone",
            "--depth",
            "1",
            "--branch",
            requestedBranch,
            "--single-branch",
            cloneRepoUrl,
            workspace,
          ],
          {
            cwd: WORKSPACES_DIR,
            log,
            env: { GIT_TERMINAL_PROMPT: "0" },
          },
        );
      } catch (cloneError) {
        const cloneMsg = redactSecrets(errorMessage(cloneError), secretValues);
        if (
          /remote branch .* not found|could not find remote branch|did not match any file/i.test(
            cloneMsg,
          ) ||
          requestedBranch === "main"
        ) {
          log(
            "warning",
            `Clone of branch "${requestedBranch}" failed (${cloneMsg}) — retrying with repository default branch.`,
          );
          await cloneDefaultBranch();
          try {
            const gitDefault = simpleGit({ baseDir: workspace });
            const resolvedBranch = (await gitDefault.revparse(["--abbrev-ref", "HEAD"])).trim();
            if (resolvedBranch && resolvedBranch !== "HEAD") {
              log("info", `Checked out repository default branch "${resolvedBranch}".`);
              db.prepare("UPDATE deployments SET branch = ? WHERE id = ?").run(
                resolvedBranch,
                deploymentId,
              );
              if (project.branch === requestedBranch) {
                db.prepare("UPDATE projects SET branch = ? WHERE id = ?").run(
                  resolvedBranch,
                  project.id,
                );
              }
            }
          } catch {
            // Keep existing branch metadata if revparse fails.
          }
        } else {
          throw new Error(cloneMsg);
        }
      }
    }

    if (ghToken) {
      try {
        const gitClean = simpleGit({ baseDir: workspace });
        await gitClean.remote(["set-url", "origin", parsedRepo.repoUrl]);
      } catch {
        // Ignore remote reset errors if not needed.
      }
    }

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

    const buildOpts = deploymentBuildOptions.get(deploymentId) ?? { noCache: false };
    const noCache = buildOpts.noCache || !project.useBuildCache;
    const requestedBuildContext = resolveWithin(
      workspace,
      project.rootDir || ".",
      "Root directory",
    );
    if (!fs.existsSync(requestedBuildContext) || !fs.statSync(requestedBuildContext).isDirectory()) {
      throw new Error(`Root directory "${project.rootDir}" was not found in the repository.`);
    }
    const requestedDockerfilePath = resolveWithin(
      requestedBuildContext,
      project.dockerfilePath || "Dockerfile",
      "Dockerfile path",
    );
    const customDockerfileOverride = normalizeCustomDockerfile(project.customDockerfile);
    const resolution = await resolveDeploymentDockerfile({
      buildContext: requestedBuildContext,
      requestedDockerfilePath,
      customDockerfile: customDockerfileOverride,
      configuredContainerPort: project.containerPort,
      configuredRootDir: project.rootDir || ".",
    });
    let buildContext = resolution.buildContext;
    let dockerfileFull = resolution.dockerfilePath;
    let effectiveContainerPort = resolution.containerPort;
    let detectedFramework = resolution.detectedFramework;

    for (const note of resolution.notes) {
      log(note.includes("incompatible") ? "warning" : "info", note);
    }

    if (resolution.source === "repository") {
      log(
        "info",
        `Using repository Dockerfile (${path.relative(workspace, dockerfileFull).replace(/\\/g, "/")}).`,
      );
      if (resolution.portNote) {
        log("info", resolution.portNote);
      }
    } else if (resolution.source === "custom") {
      log("info", "No repository Dockerfile found — using saved custom Dockerfile override.");
      if (resolution.portNote) {
        log("info", resolution.portNote);
      }
    } else {
      log(
        "info",
        `Auto-Dockerfile active: ${resolution.label} (Container Port: ${effectiveContainerPort})`,
      );
      for (const dfLine of resolution.dockerfileContent.split("\n")) {
        log("info", `  ${dfLine || " "}`);
      }
    }

    db.prepare(
      "UPDATE projects SET framework = ?, detected_framework = ?, container_port = ? WHERE id = ?",
    ).run(detectedFramework, detectedFramework, effectiveContainerPort, project.id);

    log("info", "==> [3/7] Running tests");
    if (project.testCommand?.trim()) {
      log("info", `Test command: ${project.testCommand}`);
      await runStreamingCommand(project.testCommand, [], {
        cwd: buildContext,
        log,
        env: envEntriesToRecord(projectEnvVars),
        shell: true,
      });
      log("success", "Tests passed.");
    } else {
      log("info", "No test command configured — skipping tests.");
    }

    log("info", "==> [4/7] Building Docker image");
    const resolvedWorkspace = workspace;
    const writeBuildEnvFiles = async (targetCtx: string) => {
      if (projectEnvVars.length === 0) {
        const hasAnyEnvFile = fs.readdirSync(targetCtx).some((f) => f.startsWith(".env"));
        if (!hasAnyEnvFile) {
          const emptyEnvPath = path.join(targetCtx, ".env.local");
          await fsp.writeFile(emptyEnvPath, "", { encoding: "utf8", mode: 0o600 });
          await fsp.chmod(emptyEnvPath, 0o600).catch(() => undefined);
        }
        return;
      }
      const envContent = formatDotEnvLocal(projectEnvVars);
      const buildEnvPath = path.join(targetCtx, ".env.local");
      await fsp.writeFile(buildEnvPath, envContent, { encoding: "utf8", mode: 0o600 });
      await fsp.chmod(buildEnvPath, 0o600).catch(() => undefined);
      if (targetCtx !== resolvedWorkspace) {
        const rootEnvPath = path.join(resolvedWorkspace, ".env.local");
        await fsp.writeFile(rootEnvPath, envContent, { encoding: "utf8", mode: 0o600 });
        await fsp.chmod(rootEnvPath, 0o600).catch(() => undefined);
      }
      log(
        "info",
        `Prepared ${projectEnvVars.length} environment variable(s) in .env.local for build.`,
      );
    };
    await writeBuildEnvFiles(buildContext);

    const image = deployment.image || `${project.imageBase}:v${deploymentId}`;
    const runDockerBuild = async (targetCtx: string, targetDockerfile: string) => {
      const ignoreStatus = await ensureBuildDockerignore(targetCtx);
      if (targetCtx !== resolvedWorkspace) {
        await ensureBuildDockerignore(resolvedWorkspace);
      }
      if (ignoreStatus === "created") {
        log("info", "Created .dockerignore (**/node_modules, .git) for clean Linux build.");
      } else if (ignoreStatus === "appended") {
        log("info", "Appended **/node_modules to existing .dockerignore.");
      }

      const buildArgs = [
        "build",
        ...(noCache ? ["--no-cache"] : []),
        "-f",
        targetDockerfile,
        "-t",
        image,
        ".",
      ];
      log("info", `docker build ${noCache ? "--no-cache " : ""}-t ${image} .`);
      await runStreamingCommand("docker", buildArgs, {
        cwd: targetCtx,
        log,
        env: dockerCliEnv(),
      });
      await docker.getImage(image).inspect();
    };

    try {
      await runDockerBuild(buildContext, dockerfileFull);
    } catch (buildError) {
      if (resolution.source === "repository") {
        log(
          "warning",
          `Repository Dockerfile build failed (${errorMessage(buildError)}) — retrying once with Auto-Dockerfile fallback.`,
        );
        const fallback = await resolveAutoFallbackDockerfile({
          buildContext,
          configuredRootDir: project.rootDir || ".",
        });
        if (fallback.buildContext !== buildContext) {
          buildContext = fallback.buildContext;
          await writeBuildEnvFiles(buildContext);
        }
        dockerfileFull = fallback.dockerfilePath;
        effectiveContainerPort = fallback.containerPort;
        detectedFramework = fallback.detectedFramework;
        for (const note of fallback.notes) {
          log("info", note);
        }
        log(
          "info",
          `Fallback Auto-Dockerfile generated: ${fallback.label} (Container Port: ${effectiveContainerPort})`,
        );
        for (const dfLine of fallback.dockerfileContent.split("\n")) {
          log("info", `  ${dfLine || " "}`);
        }
        db.prepare(
          "UPDATE projects SET framework = ?, detected_framework = ?, container_port = ? WHERE id = ?",
        ).run(detectedFramework, detectedFramework, effectiveContainerPort, project.id);

        await runDockerBuild(buildContext, dockerfileFull);
      } else {
        throw buildError;
      }
    }

    log("success", `Docker image built: ${image}`);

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

    const previousDeployment = project.currentDeploymentId
      ? getDeployment(project.currentDeploymentId)
      : undefined;

    log("info", "==> [6/7] Stopping previous container");
    await stopProjectContainers(project.id, log);
    db.prepare("UPDATE projects SET current_deployment_id = NULL WHERE id = ?").run(project.id);
    log("success", "Previous container stopped (if any).");

    log("info", "==> [7/7] Starting new container & verifying health");
    const hostPort = await allocateHostPort(project.hostPort);
    let containerId: string;

    try {
      containerId = await startProjectContainer({
        project,
        deploymentId,
        image,
        hostPort,
        containerPort: effectiveContainerPort,
      });
    } finally {
      releaseHostPort(hostPort);
    }

    try {
      const healthBaseDomain = await resolveBaseDomain();
      const healthSlug = slugifyProjectName(project.slug || project.imageBase || project.name);
      await waitForContainerHealth({
        containerId,
        hostPort,
        healthPath: project.healthCheckPath || "/",
        hostHeader: project.customDomain || `${healthSlug}.${healthBaseDomain}`,
        timeoutSeconds: project.healthCheckTimeout || 30,
        log,
      });
    } catch (healthError) {
      log("error", `Health check failure: ${errorMessage(healthError)}`);
      try {
        const lastLogs = await captureDockerLogs(containerId, 30, secretValues);
        if (lastLogs.trim()) {
          log("error", "--- Last 30 container log lines ---");
          for (const l of lastLogs.split(/\r?\n/).slice(-30)) {
            if (l.trim()) log("stderr", l);
          }
        }
      } catch {
        // Ignore log capture errors if container is already gone.
      }

      await stopProjectContainers(project.id, log);

      if (
        previousDeployment &&
        previousDeployment.status === "success" &&
        previousDeployment.image
      ) {
        try {
          await docker.getImage(previousDeployment.image).inspect();
          const rollbackPort = await allocateHostPort(project.hostPort);
          try {
            const restoredId = await startProjectContainer({
              project,
              deploymentId: previousDeployment.id,
              image: previousDeployment.image,
              hostPort: rollbackPort,
              containerPort: project.containerPort,
            });
            db.prepare(
              "UPDATE deployments SET container_id = ?, host_port = ? WHERE id = ?",
            ).run(restoredId, rollbackPort, previousDeployment.id);
            db.prepare("UPDATE projects SET current_deployment_id = ? WHERE id = ?").run(
              previousDeployment.id,
              project.id,
            );
            log(
              "warning",
              `Auto-rollback complete: restored previous deployment #${previousDeployment.id} on port ${rollbackPort}.`,
            );
          } finally {
            releaseHostPort(rollbackPort);
          }
        } catch (rollbackError) {
          log("error", `Auto-rollback failed: ${errorMessage(rollbackError)}`);
        }
      }

      throw healthError;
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

    const { baseDomain } = await runCaddySync(log);
    const livePublicUrl = resolveProjectLivePublicUrl(project.slug, project.customDomain, baseDomain);
    db.prepare("UPDATE projects SET public_url = ? WHERE id = ?").run(livePublicUrl, project.id);

    log(
      "success",
      `Deployment successful. Live URL: ${livePublicUrl} -> 127.0.0.1:${hostPort} (container port ${effectiveContainerPort}).`,
    );

    createNotification(
      "success",
      "Deployment successful",
      `${project.name} deployed (deployment #${deploymentId}) at ${livePublicUrl}.`,
      deploymentId,
    );
    const completedDep = getDeployment(deploymentId);
    const durationSec = completedDep?.startedAt
      ? `${Math.max(1, Math.round((Date.parse(finishedAt) - Date.parse(completedDep.startedAt)) / 1000))}s`
      : undefined;
    dispatchNotificationWebhooks("success", project.id, {
      projectName: project.name,
      branch: deployment.branch,
      commitSha,
      commitMessage,
      status: "Success",
      duration: durationSec,
      liveUrl: livePublicUrl,
    });
    io.emit("containers:changed");
    broadcastDeployment(deploymentId);
    await pruneOldProjectImages(project.id, deploymentId, 3, log).catch(() => undefined);
  } catch (error) {
    const message = redactSecrets(errorMessage(error), secretValues);
    log("error", `Pipeline failed: ${message}`);

    const failedAt = nowIso();
    db.prepare(
      "UPDATE deployments SET status = 'failed', error = ?, finished_at = ? WHERE id = ?",
    ).run(message, failedAt, deploymentId);

    createNotification(
      "error",
      "Deployment failed",
      `${project.name} deployment #${deploymentId} failed: ${truncate(message, 200)}`,
      deploymentId,
    );
    const failedDep = getDeployment(deploymentId);
    const durationSec = failedDep?.startedAt
      ? `${Math.max(1, Math.round((Date.parse(failedAt) - Date.parse(failedDep.startedAt)) / 1000))}s`
      : undefined;
    dispatchNotificationWebhooks("failure", project.id, {
      projectName: project.name,
      branch: deployment.branch,
      commitSha: failedDep?.commitSha,
      commitMessage: failedDep?.commitMessage,
      status: "Failed",
      duration: durationSec,
      details: truncate(message, 200),
    });
    io.emit("containers:changed");
    broadcastDeployment(deploymentId);
    console.error(`[deploy:${deploymentId}] ${message}`);
  } finally {
    activeProjects.delete(project.id);
    deploymentBuildOptions.delete(deploymentId);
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

app.get(
  "/api/health",
  asyncHandler(async (_req, res) => {
    let dockerHealthy = false;
    try {
      await withTimeout(docker.ping(), 2_000, "Docker ping");
      dockerHealthy = true;
    } catch {
      dockerHealthy = false;
    }
    res.json({ ok: true, docker: dockerHealthy, time: nowIso() });
  }),
);

// Routes: authentication

app.get("/api/auth/status", (req: Request & { authUser?: AuthUser }, res) => {
  res.json({ initialized: AUTH_CONFIGURED, user: req.authUser ?? null });
});

app.post(
  "/api/auth/setup",
  asyncHandler(async () => {
    throw new HttpError(
      403,
      "Admin credentials are configured strictly via ADMIN_ID and ADMIN_PASSWORD in backend .env.",
    );
  }),
);

function createAuthRateLimiter() {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    skipSuccessfulRequests: true,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({ error: "Too many login attempts. Try again later." });
    },
  });
}

const loginRateLimiter = createAuthRateLimiter();
const registerRateLimiter = createAuthRateLimiter();

app.post(
  "/api/auth/register",
  registerRateLimiter,
  asyncHandler(async (req, res) => {
    const body = req.body as Record<string, unknown>;
    const username = String(body.username ?? body.id ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");
    const inviteCode = String(body.inviteCode ?? "").trim();

    if (REGISTRATION_CODE) {
      if (!inviteCode || !timingSafeTextEqual(inviteCode, REGISTRATION_CODE)) {
        throw new HttpError(403, "Invalid or missing registration invite code.");
      }
    }

    if (!/^[a-z0-9_-]{3,32}$/.test(username)) {
      throw new HttpError(
        400,
        "Username must be 3–32 characters using letters, numbers, underscores, or hyphens.",
      );
    }

    if (password.length < 6 || password.length > 256) {
      throw new HttpError(400, "Password must be between 6 and 256 characters.");
    }

    if (ADMIN_ID && username === ADMIN_ID.trim().toLowerCase()) {
      throw new HttpError(409, "Username already taken.");
    }

    const existing = db
      .prepare("SELECT id FROM users WHERE LOWER(username) = LOWER(?)")
      .get(username);
    if (existing) {
      throw new HttpError(409, "Username already taken.");
    }

    const passwordHash = hashPassword(password);
    const createdAt = nowIso();
    let createdUser: AuthUser;

    if (USERS_ID_IS_INTEGER) {
      const result = db
        .prepare(
          "INSERT INTO users (username, password_hash, role, created_at) VALUES (?, ?, 'user', ?)",
        )
        .run(username, passwordHash, createdAt);
      createdUser = db
        .prepare("SELECT id, username, role, created_at AS createdAt FROM users WHERE id = ?")
        .get(Number(result.lastInsertRowid)) as AuthUser;
    } else {
      const userId = crypto.randomUUID();
      db.prepare(
        "INSERT INTO users (id, username, password_hash, role, created_at) VALUES (?, ?, ?, 'user', ?)",
      ).run(userId, username, passwordHash, createdAt);
      createdUser = db
        .prepare("SELECT id, username, role, created_at AS createdAt FROM users WHERE id = ?")
        .get(userId) as AuthUser;
    }

    const token = signJwt({
      sub: createdUser.id,
      username: createdUser.username,
      role: createdUser.role,
    });
    res.status(201).json({
      token,
      expiresIn: AUTH_TOKEN_TTL_SECONDS,
      user: createdUser,
    });
  }),
);

app.post(
  "/api/auth/login",
  loginRateLimiter,
  asyncHandler(async (req, res) => {
    const body = req.body as Record<string, unknown>;
    const submittedId = String(body.id ?? body.username ?? "").trim();
    const password = String(body.password ?? "");

    if (!submittedId || !password) {
      throw new HttpError(400, "Enter both ID and password.");
    }

    let user: AuthUser | null = authenticateEnvAdmin(submittedId, password);

    if (!user) {
      const lookup = submittedId.toLowerCase();
      const row = db
        .prepare(
          "SELECT id, username, password_hash AS passwordHash, role, created_at AS createdAt FROM users WHERE LOWER(username) = LOWER(?)",
        )
        .get(lookup) as (AuthUser & { passwordHash: string }) | undefined;

      if (row && verifyPassword(password, row.passwordHash)) {
        user = {
          id: row.id,
          username: row.username,
          role: row.role,
          createdAt: row.createdAt,
        };
      }
    }

    if (!user) {
      throw new HttpError(401, "Invalid ID or password.");
    }

    const token = signJwt({ sub: user.id, username: user.username, role: user.role });
    res.json({
      token,
      expiresIn: AUTH_TOKEN_TTL_SECONDS,
      user,
    });
  }),
);

app.post("/api/auth/logout", (_req, res) => {
  res.json({ ok: true });
});

app.get("/api/auth/me", (req: Request & { authUser?: AuthUser }, res) => {
  if (!req.authUser) {
    res.status(401).json({ error: "Not authenticated." });
    return;
  }
  res.json({ user: req.authUser });
});

// Routes: GitHub OAuth & repository listing

interface GitHubConnectionRow {
  id: number;
  userId: number;
  githubUserId: string | null;
  username: string;
  avatarUrl: string | null;
  accessToken: string;
  scope: string | null;
  createdAt: string;
  updatedAt: string;
}

const githubOAuthStates = new Map<
  string,
  { userId: number; redirectOrigin: string; expiresAt: number }
>();

function pruneGitHubOAuthStates(): void {
  const now = Date.now();
  for (const [k, v] of githubOAuthStates) {
    if (v.expiresAt <= now) githubOAuthStates.delete(k);
  }
}

function getGitHubConnection(preferredUserId?: number): GitHubConnectionRow | undefined {
  if (preferredUserId !== undefined) {
    const exact = db
      .prepare(
        `SELECT id, user_id AS userId, github_user_id AS githubUserId, username, avatar_url AS avatarUrl,
                access_token AS accessToken, scope, created_at AS createdAt, updated_at AS updatedAt
         FROM github_connections WHERE user_id = ? LIMIT 1`,
      )
      .get(preferredUserId) as GitHubConnectionRow | undefined;
    if (exact) return exact;
  }
  return db
    .prepare(
      `SELECT id, user_id AS userId, github_user_id AS githubUserId, username, avatar_url AS avatarUrl,
              access_token AS accessToken, scope, created_at AS createdAt, updated_at AS updatedAt
       FROM github_connections ORDER BY updated_at DESC LIMIT 1`,
    )
    .get() as GitHubConnectionRow | undefined;
}

function getGitHubAccessToken(preferredUserId?: number): string | null {
  const conn = getGitHubConnection(preferredUserId);
  return conn?.accessToken || GITHUB_TOKEN || null;
}

function resolveGitHubFrontendRedirectOrigin(req: Request): string {
  const referer = req.get("referer") || "";
  if (referer) {
    try {
      const parsed = new URL(referer);
      return parsed.origin;
    } catch {
      // Ignore invalid referer.
    }
  }
  return "";
}

function createGitHubOAuthAuthorizeUrl(req: Request & { authUser?: AuthUser }): string {
  if (!GITHUB_CLIENT_ID || !GITHUB_CLIENT_SECRET || !GITHUB_CALLBACK_URL) {
    throw new HttpError(
      400,
      "GitHub OAuth is not configured. Set GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET and GITHUB_CALLBACK_URL in the backend .env file.",
    );
  }

  pruneGitHubOAuthStates();
  const state = crypto.randomBytes(24).toString("hex");
  const userId = githubConnectionUserId(req.authUser);
  const redirectOrigin = resolveGitHubFrontendRedirectOrigin(req);
  githubOAuthStates.set(state, {
    userId,
    redirectOrigin,
    expiresAt: Date.now() + 10 * 60_000,
  });

  const authUrl = new URL("https://github.com/login/oauth/authorize");
  authUrl.searchParams.set("client_id", GITHUB_CLIENT_ID);
  authUrl.searchParams.set("redirect_uri", GITHUB_CALLBACK_URL);
  authUrl.searchParams.set("scope", "repo,admin:repo_hook,read:user");
  authUrl.searchParams.set("state", state);

  return authUrl.toString();
}

app.get("/api/github/connect-url", (req: Request & { authUser?: AuthUser }, res) => {
  res.json({ url: createGitHubOAuthAuthorizeUrl(req) });
});

app.get("/api/github/connect", (req: Request & { authUser?: AuthUser }, res) => {
  res.redirect(createGitHubOAuthAuthorizeUrl(req));
});

app.get(
  "/api/github/callback",
  asyncHandler(async (req, res) => {
    const code = String(req.query.code ?? "").trim();
    const state = String(req.query.state ?? "").trim();
    const oauthError = String(req.query.error ?? "").trim();

    pruneGitHubOAuthStates();
    const stateEntry = state ? githubOAuthStates.get(state) : undefined;
    if (state) githubOAuthStates.delete(state);

    const redirectPrefix = stateEntry?.redirectOrigin || "";
    const redirectWith = (query: string) => {
      res.redirect(`${redirectPrefix}/projects?${query}`);
    };

    if (oauthError) {
      redirectWith(`github_error=${encodeURIComponent(oauthError)}`);
      return;
    }

    if (!code || !state || !stateEntry) {
      redirectWith("github_error=invalid_oauth_state");
      return;
    }

    if (!GITHUB_CLIENT_ID || !GITHUB_CLIENT_SECRET) {
      redirectWith("github_error=oauth_not_configured");
      return;
    }

    const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "User-Agent": "DeployDeck-Portal",
      },
      body: JSON.stringify({
        client_id: GITHUB_CLIENT_ID,
        client_secret: GITHUB_CLIENT_SECRET,
        code,
        redirect_uri: GITHUB_CALLBACK_URL,
      }),
      signal: AbortSignal.timeout(12_000),
    });

    const tokenPayload = (await tokenRes.json().catch(() => ({}))) as {
      access_token?: string;
      scope?: string;
      error?: string;
      error_description?: string;
    };

    if (!tokenRes.ok || !tokenPayload.access_token) {
      const errMsg =
        tokenPayload.error_description || tokenPayload.error || "token_exchange_failed";
      redirectWith(`github_error=${encodeURIComponent(errMsg)}`);
      return;
    }

    const userRes = await fetch("https://api.github.com/user", {
      headers: {
        Authorization: `Bearer ${tokenPayload.access_token}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "DeployDeck-Portal",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      signal: AbortSignal.timeout(12_000),
    });

    if (!userRes.ok) {
      redirectWith("github_error=github_user_fetch_failed");
      return;
    }

    const ghUser = (await userRes.json()) as {
      id?: number;
      login?: string;
      avatar_url?: string;
    };
    if (!ghUser.login) {
      redirectWith("github_error=missing_github_username");
      return;
    }

    const stamp = nowIso();
    db.prepare(
      `INSERT INTO github_connections (user_id, github_user_id, username, avatar_url, access_token, scope, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         github_user_id = excluded.github_user_id,
         username = excluded.username,
         avatar_url = excluded.avatar_url,
         access_token = excluded.access_token,
         scope = excluded.scope,
         updated_at = excluded.updated_at`,
    ).run(
      stateEntry.userId,
      ghUser.id ? String(ghUser.id) : null,
      ghUser.login,
      ghUser.avatar_url || null,
      tokenPayload.access_token,
      tokenPayload.scope || "repo,read:user",
      stamp,
      stamp,
    );

    commitCache.clear();
    redirectWith("github=connected");
  }),
);

app.get("/api/github/status", (req: Request & { authUser?: AuthUser }, res) => {
  const conn = getGitHubConnection(githubConnectionUserId(req.authUser));
  const oauthConfigured = Boolean(GITHUB_CLIENT_ID && GITHUB_CLIENT_SECRET && GITHUB_CALLBACK_URL);
  if (!conn) {
    res.json({ connected: false, oauthConfigured });
    return;
  }
  res.json({
    connected: true,
    username: conn.username,
    avatarUrl: conn.avatarUrl || undefined,
    oauthConfigured,
  });
});

app.post("/api/github/disconnect", (_req, res) => {
  db.prepare("DELETE FROM github_connections").run();
  commitCache.clear();
  res.json({ ok: true });
});

app.get(
  "/api/github/repos",
  asyncHandler(async (req: Request & { authUser?: AuthUser }, res) => {
    const conn = getGitHubConnection(githubConnectionUserId(req.authUser));
    if (!conn?.accessToken) {
      throw new HttpError(400, "GitHub account is not connected.");
    }

    const ghRes = await fetch(
      "https://api.github.com/user/repos?sort=updated&per_page=100&affiliation=owner,collaborator,organization_member",
      {
        headers: {
          Authorization: `Bearer ${conn.accessToken}`,
          Accept: "application/vnd.github+json",
          "User-Agent": "DeployDeck-Portal",
          "X-GitHub-Api-Version": "2022-11-28",
        },
        signal: AbortSignal.timeout(15_000),
      },
    );

    if (!ghRes.ok) {
      if (ghRes.status === 401) {
        throw new HttpError(
          401,
          "GitHub access token is invalid or revoked. Disconnect and reconnect your GitHub account.",
        );
      }
      throw new HttpError(502, `GitHub repository fetch failed with status ${ghRes.status}.`);
    }

    const repos = (await ghRes.json()) as Array<{
      id: number;
      name: string;
      full_name: string;
      private: boolean;
      default_branch: string;
      clone_url: string;
      html_url: string;
      updated_at: string;
    }>;

    res.json(
      repos.map((r) => ({
        id: r.id,
        name: r.name,
        full_name: r.full_name,
        private: Boolean(r.private),
        default_branch: r.default_branch || "main",
        clone_url: r.clone_url,
        html_url: r.html_url,
        updated_at: r.updated_at,
      })),
    );
  }),
);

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

    const hostPort = normalizeHostPort(body.hostPort);
    const rootDir = normalizeRelativeSubpath(body.rootDir, ".", "Root directory");
    const dockerfilePath = normalizeRelativeSubpath(
      body.dockerfilePath,
      "Dockerfile",
      "Dockerfile path",
    );
    const restartPolicy = normalizeRestartPolicy(body.restartPolicy);
    const useBuildCache = body.useBuildCache === undefined ? true : Boolean(body.useBuildCache);
    const autoDeploy = body.autoDeploy === undefined ? true : Boolean(body.autoDeploy);
    const volumes = normalizeVolumeMounts(body.volumes);
    const healthCheckPath = normalizeHealthCheckPath(body.healthCheckPath);
    const healthCheckTimeout = normalizeHealthCheckTimeout(body.healthCheckTimeout);
    const customDockerfile = normalizeCustomDockerfile(body.customDockerfile);
    const webhookSecret = crypto.randomBytes(16).toString("hex");

    const envVars =
      body.envVars !== undefined ? validateAndNormalizeEnvVars(body.envVars) : [];

    const existing = db
      .prepare("SELECT id FROM projects WHERE name = ? COLLATE NOCASE")
      .get(name);
    if (existing) {
      throw new HttpError(409, "A project with that name already exists.");
    }

    const customDomain = normalizeOptionalCustomDomain(body.customDomain);
    if (customDomain) {
      await assertCustomDomainAvailable(customDomain);
    }

    const slug = uniqueProjectSlug(
      body.slug !== undefined ? String(body.slug || name) : name,
    );
    const baseDomain = await resolveBaseDomain();
    const publicUrl = resolveProjectLivePublicUrl(slug, customDomain, baseDomain);

    const input: CreateProjectInput = {
      name,
      repoUrl: parsed.repoUrl,
      branch,
      testCommand: testCommandRaw || null,
      dockerImage,
      containerPort: containerPortRaw,
      hostPort,
      rootDir,
      dockerfilePath,
      restartPolicy,
      useBuildCache,
      autoDeploy,
      volumes,
      webhookSecret,
      healthCheckPath,
      healthCheckTimeout,
      customDockerfile,
      slug,
      customDomain,
      imageBase: uniqueImageBase(name),
    };

    const result = db
      .prepare(
        `INSERT INTO projects
          (name, repo_url, branch, test_command, docker_image, container_port, host_port, root_dir, dockerfile_path, restart_policy, use_build_cache, auto_deploy, volumes_json, webhook_secret, health_check_path, health_check_timeout, custom_dockerfile, slug, public_url, custom_domain, image_base, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.name,
        input.repoUrl,
        input.branch,
        input.testCommand,
        input.dockerImage,
        input.containerPort,
        input.hostPort,
        input.rootDir,
        input.dockerfilePath,
        input.restartPolicy,
        input.useBuildCache ? 1 : 0,
        input.autoDeploy ? 1 : 0,
        JSON.stringify(input.volumes),
        input.webhookSecret,
        input.healthCheckPath,
        input.healthCheckTimeout,
        input.customDockerfile,
        input.slug,
        publicUrl,
        input.customDomain,
        input.imageBase,
        nowIso(),
      );

    const project = getProject(Number(result.lastInsertRowid));
    if (!project) throw new HttpError(500, "Project was created but could not be loaded.");

    if (envVars.length > 0) {
      await replaceProjectEnvVars(project.id, envVars);
    }

    if (customDomain) {
      void runCaddySync();
    }

    res.status(201).json(project);
  }),
);

app.patch(
  "/api/projects/:id",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, "project id");
    const current = getProjectOrThrow(id);
    const body = req.body as Record<string, unknown>;

    const name =
      body.name !== undefined ? String(body.name ?? "").trim() : current.name;
    if (name.length < 2 || name.length > 60) {
      throw new HttpError(400, "Project name must be between 2 and 60 characters.");
    }

    const duplicate = db
      .prepare("SELECT id FROM projects WHERE name = ? COLLATE NOCASE AND id != ?")
      .get(name, id);
    if (duplicate) {
      throw new HttpError(409, "Another project with that name already exists.");
    }

    const branch = body.branch !== undefined ? normalizeBranch(body.branch) : current.branch;
    const rootDir =
      body.rootDir !== undefined
        ? normalizeRelativeSubpath(body.rootDir, ".", "Root directory")
        : current.rootDir;
    const dockerfilePath =
      body.dockerfilePath !== undefined
        ? normalizeRelativeSubpath(body.dockerfilePath, "Dockerfile", "Dockerfile path")
        : current.dockerfilePath;

    const containerPort =
      body.containerPort !== undefined ? Number(body.containerPort) : current.containerPort;
    if (!Number.isInteger(containerPort) || containerPort < 1 || containerPort > 65535) {
      throw new HttpError(400, "Container port must be an integer between 1 and 65535.");
    }

    const hostPort =
      body.hostPort !== undefined ? normalizeHostPort(body.hostPort) : current.hostPort;
    const testCommand =
      body.testCommand !== undefined
        ? String(body.testCommand ?? "").trim() || null
        : current.testCommand;
    if (testCommand && testCommand.length > 500) {
      throw new HttpError(400, "Test command must be 500 characters or fewer.");
    }

    const dockerImage =
      body.dockerImage !== undefined
        ? normalizeDockerImage(body.dockerImage)
        : current.dockerImage;
    const restartPolicy =
      body.restartPolicy !== undefined
        ? normalizeRestartPolicy(body.restartPolicy)
        : current.restartPolicy;
    const useBuildCache =
      body.useBuildCache !== undefined
        ? Boolean(body.useBuildCache)
        : current.useBuildCache;
    const autoDeploy =
      body.autoDeploy !== undefined
        ? Boolean(body.autoDeploy)
        : current.autoDeploy;
    const volumes =
      body.volumes !== undefined
        ? normalizeVolumeMounts(body.volumes)
        : current.volumes;
    const healthCheckPath =
      body.healthCheckPath !== undefined
        ? normalizeHealthCheckPath(body.healthCheckPath)
        : current.healthCheckPath;
    const healthCheckTimeout =
      body.healthCheckTimeout !== undefined
        ? normalizeHealthCheckTimeout(body.healthCheckTimeout)
        : current.healthCheckTimeout;
    const customDockerfile =
      body.customDockerfile !== undefined
        ? normalizeCustomDockerfile(body.customDockerfile)
        : current.customDockerfile;
    const slug =
      body.slug !== undefined
        ? uniqueProjectSlug(String(body.slug || name), id)
        : name !== current.name
          ? uniqueProjectSlug(name, id)
          : current.slug;
    const customDomain =
      body.customDomain !== undefined
        ? normalizeOptionalCustomDomain(body.customDomain)
        : current.customDomain;
    if (customDomain && customDomain !== current.customDomain) {
      await assertCustomDomainAvailable(customDomain, id);
    }
    const baseDomain = await resolveBaseDomain();
    const publicUrl = resolveProjectLivePublicUrl(slug, customDomain, baseDomain);

    db.prepare(
      `UPDATE projects
       SET name = ?, branch = ?, root_dir = ?, dockerfile_path = ?,
           container_port = ?, host_port = ?, test_command = ?, docker_image = ?,
           restart_policy = ?, use_build_cache = ?, auto_deploy = ?, volumes_json = ?, health_check_path = ?, health_check_timeout = ?, custom_dockerfile = ?,
           slug = ?, public_url = ?, custom_domain = ?
       WHERE id = ?`,
    ).run(
      name,
      branch,
      rootDir,
      dockerfilePath,
      containerPort,
      hostPort,
      testCommand,
      dockerImage,
      restartPolicy,
      useBuildCache ? 1 : 0,
      autoDeploy ? 1 : 0,
      JSON.stringify(volumes),
      healthCheckPath,
      healthCheckTimeout,
      customDockerfile,
      slug,
      publicUrl,
      customDomain,
      id,
    );

    if (slug !== current.slug || customDomain !== current.customDomain) {
      await runCaddySync();
    }

    const updated = getProject(id);
    if (!updated) throw new HttpError(500, "Project updated but could not be reloaded.");
    res.json(updated);
  }),
);

app.put(
  "/api/projects/:id/domain",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, "project id");
    const current = getProjectOrThrow(id);
    const body = (req.body || {}) as Record<string, unknown>;
    const rawDomain = body.customDomain !== undefined ? body.customDomain : body.domain;
    const customDomain = normalizeOptionalCustomDomain(rawDomain);

    if (customDomain && customDomain !== current.customDomain) {
      await assertCustomDomainAvailable(customDomain, id);
    }

    const baseDomain = await resolveBaseDomain();
    const publicUrl = resolveProjectLivePublicUrl(current.slug, customDomain, baseDomain);
    db.prepare("UPDATE projects SET custom_domain = ?, public_url = ? WHERE id = ?").run(
      customDomain,
      publicUrl,
      id,
    );

    const { result: caddy } = await runCaddySync();
    const updated = getProject(id);
    if (!updated) throw new HttpError(500, "Project updated but could not be reloaded.");
    res.json({ project: updated, caddy });
  }),
);

app.post(
  "/api/projects/:id/webhook-secret/rotate",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, "project id");
    getProjectOrThrow(id);
    const nextSecret = crypto.randomBytes(16).toString("hex");
    db.prepare("UPDATE projects SET webhook_secret = ? WHERE id = ?").run(nextSecret, id);
    const updated = getProject(id);
    res.json({ project: updated, webhookSecret: nextSecret });
  }),
);

app.post(
  "/api/projects/:id/webhook/register",
  asyncHandler(async (req: Request & { authUser?: AuthUser }, res) => {
    const id = parseId(req.params.id, "project id");
    let project = getProjectOrThrow(id);

    const parsedRepo = normalizeGitHubUrl(project.repoUrl);
    if (!parsedRepo) {
      throw new HttpError(400, "Project repository URL must be a GitHub URL.");
    }

    const conn = getGitHubConnection(githubConnectionUserId(req.authUser));
    if (!conn) {
      throw new HttpError(
        400,
        "GitHub account is not connected. Authorize GitHub OAuth under New Project → GitHub Account first.",
      );
    }

    let webhookSecret = project.webhookSecret;
    if (!webhookSecret) {
      webhookSecret = crypto.randomBytes(16).toString("hex");
      db.prepare("UPDATE projects SET webhook_secret = ? WHERE id = ?").run(webhookSecret, id);
      project = getProjectOrThrow(id);
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const customWebhookUrl =
      typeof body.webhookUrl === "string" ? body.webhookUrl.trim() : "";

    let webhookUrl = customWebhookUrl;
    if (!webhookUrl) {
      const baseDomain = await resolveBaseDomain();
      if (CONFIGURED_BASE_DOMAIN) {
        webhookUrl = `${ENABLE_HTTPS ? "https" : "http"}://${CONFIGURED_BASE_DOMAIN}/api/webhooks/github/${project.id}`;
      } else {
        const origin = resolveGitHubFrontendRedirectOrigin(req);
        if (origin && !origin.includes("127.0.0.1") && !origin.includes("localhost")) {
          webhookUrl = `${origin}/api/webhooks/github/${project.id}`;
        } else {
          webhookUrl = `${ENABLE_HTTPS ? "https" : "http"}://${baseDomain}/api/webhooks/github/${project.id}`;
        }
      }
    }

    if (!/^https?:\/\//i.test(webhookUrl)) {
      throw new HttpError(400, "Webhook URL must start with http:// or https://.");
    }

    const apiHeaders = {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${conn.accessToken}`,
      "User-Agent": "DeployeDeck",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
    };

    const hooksListRes = await fetch(
      `https://api.github.com/repos/${parsedRepo.owner}/${parsedRepo.repo}/hooks?per_page=100`,
      { headers: apiHeaders },
    );

    if (!hooksListRes.ok) {
      const errText = await hooksListRes.text().catch(() => "");
      if (hooksListRes.status === 401 || hooksListRes.status === 403 || hooksListRes.status === 404) {
        throw new HttpError(
          403,
          `GitHub denied webhook access on ${parsedRepo.owner}/${parsedRepo.repo}. Ensure your connected GitHub account has repo admin permissions (${hooksListRes.status}).`,
        );
      }
      throw new HttpError(
        502,
        `GitHub API error (${hooksListRes.status}): ${errText || "Failed to list repository webhooks."}`,
      );
    }

    const existingHooks = (await hooksListRes.json()) as Array<{
      id: number;
      config?: { url?: string };
    }>;
    const matchedHook = existingHooks.find(
      (hook) => hook.config?.url?.replace(/\/+$/, "") === webhookUrl.replace(/\/+$/, ""),
    );

    const hookPayload = {
      name: "web",
      active: true,
      events: ["push"],
      config: {
        url: webhookUrl,
        content_type: "json",
        secret: webhookSecret,
        insecure_ssl: "0",
      },
    };

    const targetEndpoint = matchedHook
      ? `https://api.github.com/repos/${parsedRepo.owner}/${parsedRepo.repo}/hooks/${matchedHook.id}`
      : `https://api.github.com/repos/${parsedRepo.owner}/${parsedRepo.repo}/hooks`;

    const saveRes = await fetch(targetEndpoint, {
      method: matchedHook ? "PATCH" : "POST",
      headers: apiHeaders,
      body: JSON.stringify(hookPayload),
    });

    if (!saveRes.ok) {
      const errBody = await saveRes.text().catch(() => "");
      throw new HttpError(
        saveRes.status === 403 || saveRes.status === 404 ? 403 : 502,
        `Could not register webhook on GitHub (${saveRes.status}): ${errBody || "Unexpected GitHub error."}`,
      );
    }

    const savedHook = (await saveRes.json()) as { id: number };
    res.json({
      ok: true,
      hookId: savedHook.id,
      webhookUrl,
      updated: Boolean(matchedHook),
    });
  }),
);

app.get(
  "/api/projects/:id/domains",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, "project id");
    getProjectOrThrow(id);
    const rows = db
      .prepare(
        `SELECT id, project_id AS projectId, domain, ssl_enabled AS sslEnabledRaw, created_at AS createdAt
         FROM project_domains WHERE project_id = ? ORDER BY id DESC`,
      )
      .all(id) as Array<{
      id: number;
      projectId: number;
      domain: string;
      sslEnabledRaw: number;
      createdAt: string;
    }>;
    res.json(
      rows.map((r) => ({
        id: r.id,
        projectId: r.projectId,
        domain: r.domain,
        sslEnabled: Boolean(r.sslEnabledRaw),
        createdAt: r.createdAt,
      })),
    );
  }),
);

app.post(
  "/api/projects/:id/domains",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, "project id");
    getProjectOrThrow(id);
    const body = req.body as Record<string, unknown>;
    const domain = normalizeDomainName(body.domain);
    const sslEnabled = body.sslEnabled === undefined ? true : Boolean(body.sslEnabled);

    const existing = db
      .prepare("SELECT id FROM project_domains WHERE domain = ? COLLATE NOCASE")
      .get(domain);
    if (existing) {
      throw new HttpError(409, `Domain ${domain} is already assigned to a project.`);
    }

    const createdAt = nowIso();
    const result = db
      .prepare(
        "INSERT INTO project_domains (project_id, domain, ssl_enabled, created_at) VALUES (?, ?, ?, ?)",
      )
      .run(id, domain, sslEnabled ? 1 : 0, createdAt);

    void runCaddySync();

    res.status(201).json({
      id: Number(result.lastInsertRowid),
      projectId: id,
      domain,
      sslEnabled,
      createdAt,
    });
  }),
);

app.delete(
  "/api/projects/:id/domains/:domainId",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, "project id");
    const domainId = parseId(req.params.domainId, "domain id");
    getProjectOrThrow(id);
    const resDel = db
      .prepare("DELETE FROM project_domains WHERE id = ? AND project_id = ?")
      .run(domainId, id);
    if (resDel.changes === 0) throw new HttpError(404, "Domain not found.");
    void runCaddySync();
    res.json({ ok: true });
  }),
);

app.get(
  "/api/projects/:id/domains/:domainId/verify",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, "project id");
    const domainId = parseId(req.params.domainId, "domain id");
    getProjectOrThrow(id);
    const row = db
      .prepare("SELECT id, domain FROM project_domains WHERE id = ? AND project_id = ?")
      .get(domainId, id) as { id: number; domain: string } | undefined;
    if (!row) throw new HttpError(404, "Domain not found.");

    const serverPublicIp = await getServerPublicIp();
    let resolvedIps: string[] = [];
    let lookupError: string | null = null;
    try {
      const records = await dns.promises.lookup(row.domain, { all: true });
      resolvedIps = Array.from(new Set(records.map((r) => r.address)));
    } catch (error) {
      lookupError = errorMessage(error);
    }

    const matchesServer = Boolean(serverPublicIp && resolvedIps.includes(serverPublicIp));
    res.json({
      domain: row.domain,
      resolvedIps,
      serverPublicIp,
      matchesServer,
      error: lookupError,
    });
  }),
);

async function deleteProjectFully(id: number): Promise<ProjectRecord> {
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
    .prepare("SELECT id, log_file, image FROM deployments WHERE project_id = ?")
    .all(id) as Array<{ id: number; log_file: string; image: string | null }>;

  db.prepare("DELETE FROM projects WHERE id = ?").run(id);

  await fsp
    .rm(projectEnvFilePath(id), { force: true })
    .catch((error: unknown) =>
      console.warn(`[project:${id}] env file cleanup failed:`, errorMessage(error)),
    );

  const uniqueImages = Array.from(
    new Set(artifacts.map((a) => a.image).filter((img): img is string => Boolean(img))),
  );
  for (const imageRef of uniqueImages) {
    await docker
      .getImage(imageRef)
      .remove({ force: true })
      .catch(() => undefined);
  }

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

  return project;
}

app.post(
  "/api/projects/bulk-delete",
  asyncHandler(async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const rawIds = Array.isArray(body.ids)
      ? body.ids
      : Array.isArray(body.projectIds)
        ? body.projectIds
        : null;

    if (!rawIds) {
      throw new HttpError(400, "Provide an array of project ids in 'ids' or 'projectIds'.");
    }

    const deleted: string[] = [];
    const failed: Array<{ id: string; error: string }> = [];
    const seen = new Set<string>();

    for (const raw of rawIds) {
      const idStr = String(raw ?? "").trim();
      if (!idStr || seen.has(idStr)) continue;
      seen.add(idStr);

      let numericId: number;
      try {
        numericId = parseId(idStr, "project id");
      } catch (err) {
        failed.push({ id: idStr, error: errorMessage(err) });
        continue;
      }

      try {
        await deleteProjectFully(numericId);
        deleted.push(idStr);
      } catch (err) {
        failed.push({ id: idStr, error: errorMessage(err) });
      }
    }

    if (deleted.length > 0) {
      io.emit("containers:changed");
      await runCaddySync();
    }

    res.json({ deleted, failed });
  }),
);

app.delete(
  "/api/projects/:id",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, "project id");
    const project = await deleteProjectFully(id);

    io.emit("containers:changed");
    await runCaddySync();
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
  "/api/projects/:id/overview",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, "project id");
    const project = getProjectOrThrow(id);

    const projectDeployments = db
      .prepare(`${DEPLOYMENT_SELECT} WHERE d.project_id = ? ORDER BY d.id DESC LIMIT 20`)
      .all(id) as DeploymentRecord[];

    const activeDeployment =
      projectDeployments.find((d) => d.status === "running" || d.status === "queued") ?? null;
    const latestDeployment = projectDeployments[0] ?? null;

    const currentDep = project.currentDeploymentId
      ? projectDeployments.find((d) => d.id === project.currentDeploymentId) ??
        getDeployment(project.currentDeploymentId) ??
        null
      : null;

    const dockerStatus = await getDockerStatus();
    let containerInfo: SerializedContainer | null = null;
    let containerStartedAt: string | null = null;
    let containerStats: Awaited<ReturnType<typeof fetchContainerStats>> = null;

    if (dockerStatus.available) {
      const found = await findProjectContainerInfo(id, currentDep?.containerId);
      if (found) {
        containerInfo = serializeContainer(found);
        try {
          const inspected = await docker.getContainer(found.Id).inspect();
          containerStartedAt = inspected.State?.StartedAt || null;
        } catch {
          containerStartedAt = null;
        }
        if (found.State === "running") {
          containerStats = await fetchContainerStats(found.Id);
        }
      }
    }

    res.json({
      project,
      activeDeployment,
      latestDeployment,
      currentDeployment: currentDep,
      dockerAvailable: dockerStatus.available,
      container: containerInfo
        ? { ...containerInfo, startedAt: containerStartedAt }
        : null,
      containerStats,
    });
  }),
);

async function executeProjectContainerAction(
  id: number,
  action: "start" | "stop" | "restart",
): Promise<{ ok: boolean; message: string }> {
  await requireDocker();
  const project = getProjectOrThrow(id);
  const currentDep = project.currentDeploymentId
    ? getDeployment(project.currentDeploymentId)
    : undefined;
  const found = await findProjectContainerInfo(id, currentDep?.containerId);
  if (!found) {
    throw new HttpError(404, "No container exists yet for this project. Deploy first.");
  }

  const container = docker.getContainer(found.Id);
  try {
    if (action === "start") await container.start();
    if (action === "stop") await container.stop({ t: 10 });
    if (action === "restart") await container.restart({ t: 10 });
  } catch (error) {
    const statusCode = (error as { statusCode?: number }).statusCode;
    if (statusCode === 304) {
      return {
        ok: true,
        message: `Container is already ${action === "start" ? "running" : "stopped"}.`,
      };
    }
    throw new HttpError(502, `Could not ${action} container: ${dockerErrorMessage(error)}`);
  }

  io.emit("containers:changed");
  await runCaddySync();
  if (action === "stop") {
    dispatchNotificationWebhooks("container_stop", project.id, {
      projectName: project.name,
      branch: project.branch,
      status: "Stopped",
      details: "Container stopped via DeployeDeck.",
    });
  }
  return {
    ok: true,
    message: `${project.name} container ${action === "stop" ? "stopped" : `${action}ed`}.`,
  };
}

app.post(
  "/api/projects/:id/container/:action",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, "project id");
    const action = String(req.params.action || "").toLowerCase();
    if (action !== "start" && action !== "stop" && action !== "restart") {
      throw new HttpError(400, "Action must be start, stop, or restart.");
    }
    const result = await executeProjectContainerAction(id, action);
    res.json(result);
  }),
);

app.post(
  "/api/projects/:id/restart",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, "project id");
    const result = await executeProjectContainerAction(id, "restart");
    res.json(result);
  }),
);

app.post(
  "/api/projects/:id/stop",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, "project id");
    const result = await executeProjectContainerAction(id, "stop");
    res.json(result);
  }),
);

app.get(
  "/api/projects/:id/runtime-logs",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, "project id");
    const project = getProjectOrThrow(id);
    const tailRaw = Number(req.query.tail ?? 200);
    const tail = Number.isFinite(tailRaw) ? Math.max(10, Math.min(2000, Math.floor(tailRaw))) : 200;

    const dockerStatus = await getDockerStatus();
    if (!dockerStatus.available) {
      res.json({
        logs: "",
        containerId: null,
        containerState: null,
        exists: false,
        dockerAvailable: false,
        error: dockerStatus.error || "Docker daemon unavailable.",
      });
      return;
    }

    const currentDep = project.currentDeploymentId
      ? getDeployment(project.currentDeploymentId)
      : undefined;
    const found = await findProjectContainerInfo(id, currentDep?.containerId);
    if (!found) {
      res.json({
        logs: "",
        containerId: null,
        containerState: null,
        exists: false,
        dockerAvailable: true,
        error: null,
      });
      return;
    }

    const secrets = buildRedactionList(getProjectEnvVars(id).map((entry) => entry.value));
    const logs = await captureDockerLogs(found.Id, tail, secrets);

    res.json({
      logs,
      containerId: found.Id,
      containerState: found.State,
      exists: true,
      dockerAvailable: true,
      error: null,
    });
  }),
);

app.get(
  "/api/projects/:id/runtime-logs/stream",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, "project id");
    const project = getProjectOrThrow(id);
    const tailRaw = Number(req.query.tail ?? 100);
    const tail = Number.isFinite(tailRaw) ? Math.max(10, Math.min(1000, Math.floor(tailRaw))) : 100;

    await requireDocker();
    const currentDep = project.currentDeploymentId
      ? getDeployment(project.currentDeploymentId)
      : undefined;
    const found = await findProjectContainerInfo(id, currentDep?.containerId);
    if (!found) {
      throw new HttpError(404, "No container exists yet for this project.");
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    const secrets = buildRedactionList(getProjectEnvVars(id).map((entry) => entry.value));
    const child = spawn(
      "docker",
      ["logs", "-f", "--timestamps", "--tail", String(tail), found.Id],
      { env: dockerCliEnv(), windowsHide: true },
    );

    const sendLine = (stream: "stdout" | "stderr", raw: string) => {
      const line = redactSecrets(stripAnsi(raw).trimEnd(), secrets);
      if (!line.trim()) return;
      res.write(`data: ${JSON.stringify({ line, stream })}\n\n`);
    };

    const attach = (readable: NodeJS.ReadableStream | null, stream: "stdout" | "stderr") => {
      if (!readable) return;
      let buf = "";
      readable.on("data", (chunk: Buffer | string) => {
        buf += chunk.toString();
        const parts = buf.split(/\r?\n/);
        buf = parts.pop() || "";
        for (const part of parts) sendLine(stream, part);
      });
      readable.on("end", () => {
        if (buf.trim()) sendLine(stream, buf);
      });
    };

    attach(child.stdout, "stdout");
    attach(child.stderr, "stderr");

    const heartbeat = setInterval(() => {
      if (!res.writableEnded) res.write(": keepalive\n\n");
    }, 15_000);

    child.on("close", () => {
      clearInterval(heartbeat);
      if (!res.writableEnded) {
        res.write(`event: done\ndata: {}\n\n`);
        res.end();
      }
    });

    req.on("close", () => {
      clearInterval(heartbeat);
      child.kill("SIGTERM");
    });
  }),
);

app.get(
  "/api/projects/:id/deployments",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, "project id");
    getProjectOrThrow(id);
    const requestedLimit = Number(req.query.limit ?? 100);
    const limit = Number.isFinite(requestedLimit)
      ? Math.max(1, Math.min(500, Math.floor(requestedLimit)))
      : 100;
    const rows = db
      .prepare(`${DEPLOYMENT_SELECT} WHERE d.project_id = ? ORDER BY d.id DESC LIMIT ?`)
      .all(id, limit) as DeploymentRecord[];
    res.json(rows);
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
    const noCache = Boolean(body.noCache);

    const deployment = triggerDeployment(project, {
      trigger: "manual",
      commitSha,
      commitMessage,
      branch: project.branch,
      noCache,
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

app.delete(
  "/api/deployments/:id",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, "deployment id");
    const deployment = getDeploymentOrThrow(id);

    if (deployment.status === "running" || deployment.status === "queued") {
      throw new HttpError(409, "Wait for this deployment to finish before deleting it.");
    }

    const project = getProject(deployment.projectId);
    const isActive = project?.currentDeploymentId === deployment.id;

    // Stop and remove any container belonging to this deployment.
    const dockerStatus = await getDockerStatus();
    if (dockerStatus.available) {
      const toRemove = new Set<string>();
      if (deployment.containerId) toRemove.add(deployment.containerId);

      try {
        const labeled = await docker.listContainers({
          all: true,
          filters: { label: [`devportal.deployment=${deployment.id}`] },
        });
        for (const c of labeled) toRemove.add(c.Id);
      } catch {
        // Ignore listing error and continue best-effort cleanup.
      }

      for (const cid of toRemove) {
        const container = docker.getContainer(cid);
        await container.stop({ t: 5 }).catch(() => undefined);
        await container.remove({ force: true }).catch(() => undefined);
      }
    }

    if (isActive && project) {
      db.prepare("UPDATE projects SET current_deployment_id = NULL WHERE id = ?").run(project.id);
    }

    const otherImageUses = deployment.image
      ? (db
          .prepare("SELECT COUNT(*) AS count FROM deployments WHERE image = ? AND id != ?")
          .get(deployment.image, deployment.id) as { count: number }).count
      : 0;

    db.prepare("DELETE FROM deployments WHERE id = ?").run(deployment.id);

    if (deployment.logFile) {
      await fsp.rm(path.resolve(DATA_DIR, deployment.logFile), { force: true }).catch(() => undefined);
    }
    await fsp
      .rm(path.join(WORKSPACES_DIR, `deploy-${deployment.id}`), { recursive: true, force: true })
      .catch(() => undefined);

    if (deployment.image && otherImageUses === 0 && dockerStatus.available) {
      await docker
        .getImage(deployment.image)
        .remove({ force: true })
        .catch(() => undefined);
    }

    io.emit("containers:changed");
    io.emit("deployment:deleted", { id: deployment.id, projectId: deployment.projectId });
    if (isActive) {
      await runCaddySync();
    }
    res.json({
      ok: true,
      message: isActive
        ? `Deployment #${deployment.id} deleted and its active container was removed.`
        : `Deployment #${deployment.id} deleted.`,
    });
  }),
);

async function pruneOldProjectImages(
  projectId: number,
  currentDeploymentId: number,
  keepCount = 3,
  log?: LogFn,
): Promise<void> {
  const successful = db
    .prepare(
      `SELECT id, image FROM deployments
       WHERE project_id = ? AND status = 'success' AND image IS NOT NULL AND image != ''
       ORDER BY id DESC`,
    )
    .all(projectId) as Array<{ id: number; image: string }>;

  if (successful.length <= keepCount) return;

  const retainedImages = new Set<string>();
  for (const dep of successful.slice(0, keepCount)) {
    retainedImages.add(dep.image);
  }
  const activeDep = successful.find((d) => d.id === currentDeploymentId);
  if (activeDep) retainedImages.add(activeDep.image);

  for (const oldDep of successful.slice(keepCount)) {
    if (retainedImages.has(oldDep.image)) continue;
    try {
      await docker.getImage(oldDep.image).remove({ force: false });
      log?.("info", `Pruned older image ${oldDep.image} (keeping last ${keepCount}).`);
    } catch {
      // Ignore if image is already removed or in use.
    }
  }
}

async function executeDeploymentRollback(deploymentId: number, expectedProjectId?: number) {
  const source = getDeploymentOrThrow(deploymentId);

  if (expectedProjectId !== undefined && source.projectId !== expectedProjectId) {
    throw new HttpError(404, "Deployment does not belong to this project.");
  }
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

    const hostPort = await allocateHostPort(project.hostPort);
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
    await runCaddySync();
    const updated = getDeployment(source.id);
    if (updated) io.emit("deployment:update", updated);

    return {
      ok: true,
      deployment: updated,
      message: `Rolled back ${project.name} to deployment #${source.id}.`,
    };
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
}

app.post(
  "/api/deployments/:id/rollback",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, "deployment id");
    const result = await executeDeploymentRollback(id);
    res.json(result);
  }),
);

app.post(
  "/api/projects/:id/deployments/:deploymentId/rollback",
  asyncHandler(async (req, res) => {
    const projectId = parseId(req.params.id, "project id");
    const deploymentId = parseId(req.params.deploymentId, "deployment id");
    const result = await executeDeploymentRollback(deploymentId, projectId);
    res.json(result);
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

function isTransientDockerSocketError(error: unknown): boolean {
  const candidate = error as { code?: string; cause?: { code?: string } };
  const code = (candidate?.code || candidate?.cause?.code || "").toUpperCase();
  if (code === "ECONNRESET") return true;
  const msg = dockerErrorMessage(error);
  return /socket hang up|ECONNRESET/i.test(msg);
}

async function withTransientDockerRetry<T>(operation: () => Promise<T>): Promise<T> {
  const maxRetries = 2;
  let attempt = 0;
  while (true) {
    try {
      return await operation();
    } catch (error) {
      if (attempt >= maxRetries || !isTransientDockerSocketError(error)) {
        throw error;
      }
      attempt += 1;
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
  }
}

async function resolveContainerName(
  container: Docker.Container,
  fallbackId: string,
): Promise<string> {
  try {
    const info = await withTimeout(container.inspect(), 1_500, "Docker inspect");
    const cleaned = (info.Name || "").replace(/^\/+/, "").trim();
    return cleaned || fallbackId.slice(0, 12);
  } catch {
    return fallbackId.slice(0, 12);
  }
}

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
    const containerName = await resolveContainerName(container, id);

    try {
      await withTransientDockerRetry(async () => {
        if (action === "start") await container.start();
        if (action === "stop") await container.stop({ t: 10 });
        if (action === "restart") await container.restart({ t: 10 });
      });
    } catch (error) {
      const dockerStatus = (error as { statusCode?: number }).statusCode;
      if (dockerStatus === 304) {
        res.json({
          ok: true,
          message: `Container ${containerName} is already ${action === "start" ? "running" : "stopped"}.`,
        });
        return;
      }
      const httpStatus =
        typeof dockerStatus === "number" && dockerStatus >= 400 && dockerStatus < 600
          ? dockerStatus
          : 502;
      const detail =
        httpStatus === 404
          ? "Container was not found."
          : dockerErrorMessage(error);
      console.error(`[docker] container=${id} action=${action} status=${httpStatus}: ${detail}`);
      res.status(httpStatus).json({
        error: `Docker ${action} failed for container ${containerName} (status ${httpStatus}): ${detail}`,
        statusCode: httpStatus,
        container: containerName,
      });
      return;
    }

    io.emit("containers:changed");
    await runCaddySync();
    if (action === "stop") {
      try {
        const info = await container.inspect();
        const projectIdLabel = Number(info.Config?.Labels?.["devportal.project"]);
        if (Number.isInteger(projectIdLabel) && projectIdLabel > 0) {
          const proj = getProject(projectIdLabel);
          if (proj) {
            dispatchNotificationWebhooks("container_stop", proj.id, {
              projectName: proj.name,
              branch: proj.branch,
              status: "Stopped",
              details: `Container ${id.slice(0, 12)} stopped.`,
            });
          }
        }
      } catch {
        // Ignore label inspection errors after stop.
      }
    }
    res.json({
      ok: true,
      message: `Container ${containerName} ${action === "stop" ? "stopped" : `${action}ed`}.`,
    });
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

    const container = docker.getContainer(id);
    const containerName = await resolveContainerName(container, id);

    try {
      await withTransientDockerRetry(() => container.remove({ force: true }));
    } catch (error) {
      const dockerStatus = (error as { statusCode?: number }).statusCode;
      const httpStatus =
        typeof dockerStatus === "number" && dockerStatus >= 400 && dockerStatus < 600
          ? dockerStatus
          : 502;
      const detail =
        httpStatus === 404
          ? "Container was not found."
          : dockerErrorMessage(error);
      console.error(`[docker] container=${id} action=delete status=${httpStatus}: ${detail}`);
      res.status(httpStatus).json({
        error: `Docker delete failed for container ${containerName} (status ${httpStatus}): ${detail}`,
        statusCode: httpStatus,
        container: containerName,
      });
      return;
    }

    db.prepare(
      `UPDATE projects SET current_deployment_id = NULL
       WHERE current_deployment_id IN (SELECT id FROM deployments WHERE container_id = ?)`,
    ).run(id);

    io.emit("containers:changed");
    res.json({ ok: true, message: `Container ${containerName} deleted.` });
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
    const baseDomain = await resolveBaseDomain();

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
        baseDomain,
        enableHttps: ENABLE_HTTPS,
        portalUrl: buildPortalPublicUrl(baseDomain, ENABLE_HTTPS),
      },
    });
  }),
);

function formatBytesHuman(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value >= 10 || idx === 0 ? Math.round(value) : value.toFixed(1)}${units[idx]}`;
}

function parseDockerReclaimedBytes(output: string): number {
  const matches = output.matchAll(/Total reclaimed space:\s*([\d.]+)\s*(B|kB|KB|MB|MiB|GB|GiB|TB|TiB)/gi);
  let total = 0;
  const multipliers: Record<string, number> = {
    b: 1,
    kb: 1e3,
    kib: 1024,
    mb: 1e6,
    mib: 1024 ** 2,
    gb: 1e9,
    gib: 1024 ** 3,
    tb: 1e12,
    tib: 1024 ** 4,
  };
  for (const m of matches) {
    const val = Number.parseFloat(m[1] || "0");
    const unit = (m[2] || "b").toLowerCase();
    if (Number.isFinite(val)) total += val * (multipliers[unit] || 1);
  }
  return total;
}

async function readRootDiskBytesFallback(): Promise<{
  diskTotal: number | null;
  diskUsed: number | null;
  diskFree: number | null;
  diskUsage: number | null;
}> {
  try {
    const output = await new Promise<string>((resolve, reject) => {
      const child = spawn("df", ["-B1", "/"], { stdio: ["ignore", "pipe", "ignore"] });
      let out = "";
      child.stdout.on("data", (d: Buffer) => {
        out += d.toString("utf8");
      });
      child.on("error", reject);
      child.on("close", (code) => (code === 0 ? resolve(out) : reject(new Error(`df exited ${code}`))));
    });
    const lines = output.trim().split(/\r?\n/);
    const dataLine = lines[lines.length - 1] || "";
    const parts = dataLine.trim().split(/\s+/);
    const total = Number(parts[1]);
    const used = Number(parts[2]);
    const avail = Number(parts[3]);
    if (Number.isFinite(total) && total > 0 && Number.isFinite(used)) {
      return {
        diskTotal: total,
        diskUsed: used,
        diskFree: Number.isFinite(avail) ? avail : Math.max(0, total - used),
        diskUsage: round((used / total) * 100, 1),
      };
    }
  } catch {
    // Windows dev environment or df unavailable — statfsSync handled in buildStats.
  }
  return { diskTotal: null, diskUsed: null, diskFree: null, diskUsage: null };
}

async function executeDockerPrune() {
  await requireDocker();
  const imageOutput = await runDockerCliCapture(["image", "prune", "-f"]).catch(() => "");
  const builderOutput = await runDockerCliCapture(["builder", "prune", "-f"]).catch(() => "");
  const combined = [imageOutput, builderOutput].filter(Boolean).join("\n");
  const totalBytes = parseDockerReclaimedBytes(combined);
  const reclaimedSpace =
    totalBytes > 0
      ? formatBytesHuman(totalBytes)
      : combined.match(/Total reclaimed space:\s*([^\r\n]+)/i)?.[1]?.trim() || "0B";
  return {
    ok: true,
    reclaimedSpace,
    output: combined,
    message: `Docker prune complete. Reclaimed ${reclaimedSpace}.`,
  };
}

app.get(
  "/api/system/metrics",
  asyncHandler(async (_req, res) => {
    const stats = await buildStats();
    let diskTotal = stats.diskTotal;
    let diskUsed = stats.diskUsed;
    let diskFree = stats.diskFree;
    let diskUsage = stats.diskUsage;

    if (diskTotal === null || process.platform === "linux") {
      const df = await readRootDiskBytesFallback();
      if (df.diskTotal !== null) {
        diskTotal = df.diskTotal;
        diskUsed = df.diskUsed;
        diskFree = df.diskFree;
        diskUsage = df.diskUsage;
      }
    }

    res.json({
      hostname: stats.hostname,
      cpuPercent: stats.cpuUsage,
      cpuCount: stats.cpuCount,
      ramUsed: stats.memoryUsed,
      ramTotal: stats.memoryTotal,
      ramPercent: stats.memoryUsage,
      diskUsed,
      diskTotal,
      diskFree,
      diskPercent: diskUsage,
      runningContainers: stats.runningContainers,
      dockerAvailable: stats.docker.available,
      uptime: stats.uptime,
      serverTime: stats.serverTime,
    });
  }),
);

app.post(
  "/api/system/docker-prune",
  asyncHandler(async (_req, res) => {
    const result = await executeDockerPrune();
    res.json(result);
  }),
);

app.post(
  "/api/docker/prune",
  asyncHandler(async (_req, res) => {
    const result = await executeDockerPrune();
    res.json(result);
  }),
);

// Routes: notification webhooks (Discord / Slack / Custom)

app.get("/api/notification-webhooks", (req, res) => {
  const scope = String(req.query.projectId ?? "").trim();
  const baseSelect = `
    SELECT id, project_id AS projectId, name, provider, url,
           on_success AS onSuccess, on_failure AS onFailure,
           on_container_stop AS onContainerStop, enabled,
           created_at AS createdAt, updated_at AS updatedAt
    FROM notification_webhooks
  `;
  let rows: NotificationWebhookRow[];
  if (scope === "global") {
    rows = db.prepare(`${baseSelect} WHERE project_id IS NULL ORDER BY id DESC`).all() as NotificationWebhookRow[];
  } else if (scope) {
    const projectId = parseId(scope, "project id");
    rows = db.prepare(`${baseSelect} WHERE project_id = ? ORDER BY id DESC`).all(projectId) as NotificationWebhookRow[];
  } else {
    rows = db.prepare(`${baseSelect} ORDER BY id DESC`).all() as NotificationWebhookRow[];
  }
  res.json(rows.map(serializeNotificationWebhook));
});

app.post(
  "/api/notification-webhooks",
  asyncHandler(async (req, res) => {
    const body = req.body as Record<string, unknown>;
    const projectId =
      body.projectId !== undefined && body.projectId !== null && String(body.projectId).trim() !== ""
        ? parseId(String(body.projectId), "project id")
        : null;
    if (projectId !== null) getProjectOrThrow(projectId);

    const url = validateWebhookUrl(body.url);
    const provider = normalizeWebhookProvider(body.provider, url);
    const name = String(body.name ?? "").trim() || `${provider.toUpperCase()} Webhook`;
    const onSuccess = body.onSuccess === undefined ? true : Boolean(body.onSuccess);
    const onFailure = body.onFailure === undefined ? true : Boolean(body.onFailure);
    const onContainerStop = body.onContainerStop === undefined ? true : Boolean(body.onContainerStop);
    const enabled = body.enabled === undefined ? true : Boolean(body.enabled);
    const stamp = nowIso();

    const result = db
      .prepare(
        `INSERT INTO notification_webhooks
          (project_id, name, provider, url, on_success, on_failure, on_container_stop, enabled, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        projectId,
        name.slice(0, 80),
        provider,
        url,
        onSuccess ? 1 : 0,
        onFailure ? 1 : 0,
        onContainerStop ? 1 : 0,
        enabled ? 1 : 0,
        stamp,
        stamp,
      );

    const row = db
      .prepare(
        `SELECT id, project_id AS projectId, name, provider, url,
                on_success AS onSuccess, on_failure AS onFailure,
                on_container_stop AS onContainerStop, enabled,
                created_at AS createdAt, updated_at AS updatedAt
         FROM notification_webhooks WHERE id = ?`,
      )
      .get(Number(result.lastInsertRowid)) as NotificationWebhookRow;

    res.status(201).json(serializeNotificationWebhook(row));
  }),
);

app.patch(
  "/api/notification-webhooks/:id",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, "webhook id");
    const current = db
      .prepare(
        `SELECT id, project_id AS projectId, name, provider, url,
                on_success AS onSuccess, on_failure AS onFailure,
                on_container_stop AS onContainerStop, enabled,
                created_at AS createdAt, updated_at AS updatedAt
         FROM notification_webhooks WHERE id = ?`,
      )
      .get(id) as NotificationWebhookRow | undefined;
    if (!current) throw new HttpError(404, "Notification webhook not found.");

    const body = req.body as Record<string, unknown>;
    const url = body.url !== undefined ? validateWebhookUrl(body.url) : current.url;
    const provider =
      body.provider !== undefined
        ? normalizeWebhookProvider(body.provider, url)
        : normalizeWebhookProvider(current.provider, url);
    const name = body.name !== undefined ? String(body.name ?? "").trim() || current.name : current.name;
    const onSuccess = body.onSuccess !== undefined ? Boolean(body.onSuccess) : Boolean(current.onSuccess);
    const onFailure = body.onFailure !== undefined ? Boolean(body.onFailure) : Boolean(current.onFailure);
    const onContainerStop =
      body.onContainerStop !== undefined ? Boolean(body.onContainerStop) : Boolean(current.onContainerStop);
    const enabled = body.enabled !== undefined ? Boolean(body.enabled) : Boolean(current.enabled);

    db.prepare(
      `UPDATE notification_webhooks
       SET name = ?, provider = ?, url = ?, on_success = ?, on_failure = ?, on_container_stop = ?, enabled = ?, updated_at = ?
       WHERE id = ?`,
    ).run(
      name.slice(0, 80),
      provider,
      url,
      onSuccess ? 1 : 0,
      onFailure ? 1 : 0,
      onContainerStop ? 1 : 0,
      enabled ? 1 : 0,
      nowIso(),
      id,
    );

    const updated = db
      .prepare(
        `SELECT id, project_id AS projectId, name, provider, url,
                on_success AS onSuccess, on_failure AS onFailure,
                on_container_stop AS onContainerStop, enabled,
                created_at AS createdAt, updated_at AS updatedAt
         FROM notification_webhooks WHERE id = ?`,
      )
      .get(id) as NotificationWebhookRow;

    res.json(serializeNotificationWebhook(updated));
  }),
);

app.delete("/api/notification-webhooks/:id", (req, res) => {
  const id = parseId(req.params.id, "webhook id");
  const result = db.prepare("DELETE FROM notification_webhooks WHERE id = ?").run(id);
  if (result.changes === 0) throw new HttpError(404, "Notification webhook not found.");
  res.json({ ok: true });
});

app.post(
  "/api/notification-webhooks/:id/test",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, "webhook id");
    const row = db
      .prepare(
        `SELECT id, project_id AS projectId, name, provider, url,
                on_success AS onSuccess, on_failure AS onFailure,
                on_container_stop AS onContainerStop, enabled,
                created_at AS createdAt, updated_at AS updatedAt
         FROM notification_webhooks WHERE id = ?`,
      )
      .get(id) as NotificationWebhookRow | undefined;
    if (!row) throw new HttpError(404, "Notification webhook not found.");

    const webhook = serializeNotificationWebhook(row);
    const project = webhook.projectId ? getProject(webhook.projectId) : undefined;
    const outcome = await sendWebhookToTarget(webhook, "test", {
      projectName: project?.name || "DeployDeck Portal",
      branch: project?.branch || "main",
      commitMessage: "Test notification from DeployDeck",
      status: "Test OK",
      duration: "1s",
      liveUrl: `http://${os.hostname()}:${PORT}`,
      details: "Webhook integration verified.",
    });

    if (!outcome.ok) {
      throw new HttpError(502, `Webhook test failed: ${outcome.error || "Unknown error"}`);
    }
    res.json({ ok: true, statusCode: outcome.statusCode, message: "Test notification delivered." });
  }),
);

// Lightweight analytics & reverse proxy

function hashVisitorIp(req: Request): string {
  const forwarded = req.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwarded || req.ip || req.socket.remoteAddress || "unknown";
  const day = new Date().toISOString().slice(0, 10);
  return crypto.createHash("sha256").update(`${ip}:${day}`).digest("hex").slice(0, 16);
}

function normalizeReferrer(raw: string | undefined): string {
  if (!raw) return "Direct";
  const trimmed = raw.trim();
  if (!trimmed) return "Direct";
  try {
    const parsed = new URL(trimmed);
    return parsed.host || trimmed.slice(0, 120);
  } catch {
    return trimmed.slice(0, 120);
  }
}

function recordProjectAnalytics(input: {
  projectId: number;
  path: string;
  method: string;
  statusCode: number;
  responseTimeMs: number;
  userAgent: string;
  referrer: string;
  ipHash: string;
}): void {
  try {
    db.prepare(
      `INSERT INTO project_analytics
        (project_id, path, method, status_code, response_time_ms, user_agent, referrer, ip_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      input.projectId,
      input.path.slice(0, 500) || "/",
      input.method.slice(0, 16).toUpperCase() || "GET",
      Math.max(100, Math.min(599, Math.floor(input.statusCode || 200))),
      Math.max(0, Math.round(input.responseTimeMs || 0)),
      input.userAgent.slice(0, 300),
      input.referrer.slice(0, 200),
      input.ipHash,
      nowIso(),
    );
  } catch (error) {
    console.warn("[analytics] insert failed:", errorMessage(error));
  }
}

app.get("/analytics.js", (req, res) => {
  const origin = `${req.protocol}://${req.get("host") || `localhost:${PORT}`}`;
  const script = `(() => {
  const s = document.currentScript;
  const project = s && s.getAttribute("data-project");
  if (!project) return;
  const endpoint = ${JSON.stringify(`${origin}/api/analytics/collect`)};
  let lastUrl = "";
  const send = () => {
    const url = location.pathname + location.search;
    if (url === lastUrl) return;
    lastUrl = url;
    const nav = performance && performance.getEntriesByType ? performance.getEntriesByType("navigation")[0] : null;
    const rt = nav && nav.responseEnd ? Math.round(nav.responseEnd) : 0;
    const payload = JSON.stringify({
      projectId: project,
      path: location.pathname || "/",
      method: "GET",
      statusCode: 200,
      responseTimeMs: rt,
      referrer: document.referrer || ""
    });
    if (navigator.sendBeacon) {
      navigator.sendBeacon(endpoint, new Blob([payload], { type: "application/json" }));
    } else {
      fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: payload, keepalive: true }).catch(() => {});
    }
  };
  const wrap = (fn) => function () { const r = fn.apply(this, arguments); setTimeout(send, 0); return r; };
  history.pushState = wrap(history.pushState);
  history.replaceState = wrap(history.replaceState);
  window.addEventListener("popstate", send);
  if (document.readyState === "complete") send(); else window.addEventListener("load", send, { once: true });
})();`;
  res.setHeader("Content-Type", "application/javascript; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=300");
  res.send(script);
});

app.post(
  "/api/analytics/collect",
  asyncHandler(async (req, res) => {
    const body = (req.body && typeof req.body === "object" ? req.body : {}) as Record<string, unknown>;
    const project = getProjectBySlugOrId(String(body.projectId ?? ""));
    if (!project) {
      res.status(204).end();
      return;
    }

    const reqPath = String(body.path ?? "/").trim() || "/";
    const method = String(body.method ?? "GET").trim() || "GET";
    const statusCode = Number(body.statusCode ?? 200);
    const responseTimeMs = Number(body.responseTimeMs ?? 0);

    recordProjectAnalytics({
      projectId: project.id,
      path: reqPath.startsWith("/") ? reqPath : `/${reqPath}`,
      method,
      statusCode: Number.isFinite(statusCode) ? statusCode : 200,
      responseTimeMs: Number.isFinite(responseTimeMs) ? responseTimeMs : 0,
      userAgent: req.get("user-agent") || "",
      referrer: normalizeReferrer(typeof body.referrer === "string" ? body.referrer : req.get("referer")),
      ipHash: hashVisitorIp(req),
    });

    res.status(204).end();
  }),
);

app.get(
  "/api/projects/:id/analytics",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, "project id");
    getProjectOrThrow(id);

    const rangeParam = String(req.query.range ?? "24h").toLowerCase();
    const range: "24h" | "7d" | "30d" =
      rangeParam === "7d" ? "7d" : rangeParam === "30d" ? "30d" : "24h";

    const now = Date.now();
    const spanMs =
      range === "24h" ? 24 * 3600_000 : range === "7d" ? 7 * 86_400_000 : 30 * 86_400_000;
    const cutoffIso = new Date(now - spanMs).toISOString();

    const rows = db
      .prepare(
        `SELECT path, method, status_code AS statusCode, response_time_ms AS responseTimeMs,
                referrer, ip_hash AS ipHash, created_at AS createdAt
         FROM project_analytics
         WHERE project_id = ? AND created_at >= ?
         ORDER BY created_at ASC`,
      )
      .all(id, cutoffIso) as Array<{
      path: string;
      method: string;
      statusCode: number;
      responseTimeMs: number;
      referrer: string;
      ipHash: string;
      createdAt: string;
    }>;

    const visitors = new Set<string>();
    let errorCount = 0;
    let totalResponseMs = 0;
    const statusBreakdown = { s2xx: 0, s3xx: 0, s4xx: 0, s5xx: 0 };
    const pathCounts = new Map<string, { count: number; totalMs: number }>();
    const referrerCounts = new Map<string, number>();

    const bucketMap = new Map<string, { label: string; requests: number; errors: number }>();
    if (range === "24h") {
      for (let i = 23; i >= 0; i -= 1) {
        const d = new Date(now - i * 3600_000);
        const key = d.toISOString().slice(0, 13);
        const label = `${d.getUTCHours().toString().padStart(2, "0")}:00`;
        bucketMap.set(key, { label, requests: 0, errors: 0 });
      }
    } else {
      const days = range === "7d" ? 7 : 30;
      for (let i = days - 1; i >= 0; i -= 1) {
        const d = new Date(now - i * 86_400_000);
        const key = d.toISOString().slice(0, 10);
        const label = key.slice(5);
        bucketMap.set(key, { label, requests: 0, errors: 0 });
      }
    }

    for (const row of rows) {
      if (row.ipHash) visitors.add(row.ipHash);
      totalResponseMs += row.responseTimeMs || 0;

      const code = row.statusCode || 200;
      if (code >= 500) statusBreakdown.s5xx += 1;
      else if (code >= 400) statusBreakdown.s4xx += 1;
      else if (code >= 300) statusBreakdown.s3xx += 1;
      else statusBreakdown.s2xx += 1;

      if (code >= 400) errorCount += 1;

      const pEntry = pathCounts.get(row.path) ?? { count: 0, totalMs: 0 };
      pEntry.count += 1;
      pEntry.totalMs += row.responseTimeMs || 0;
      pathCounts.set(row.path, pEntry);

      const refKey = row.referrer || "Direct";
      referrerCounts.set(refKey, (referrerCounts.get(refKey) ?? 0) + 1);

      const bucketKey = range === "24h" ? row.createdAt.slice(0, 13) : row.createdAt.slice(0, 10);
      const bucket = bucketMap.get(bucketKey);
      if (bucket) {
        bucket.requests += 1;
        if (code >= 400) bucket.errors += 1;
      }
    }

    const totalRequests = rows.length;
    const errorRate = totalRequests > 0 ? round((errorCount / totalRequests) * 100, 1) : 0;
    const avgResponseTimeMs = totalRequests > 0 ? Math.round(totalResponseMs / totalRequests) : 0;

    const topPaths = Array.from(pathCounts.entries())
      .map(([pathName, data]) => ({
        path: pathName,
        count: data.count,
        avgResponseTimeMs: Math.round(data.totalMs / data.count),
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    const topReferrers = Array.from(referrerCounts.entries())
      .map(([referrer, count]) => ({ referrer, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    res.json({
      range,
      summary: {
        totalRequests,
        uniqueVisitors: visitors.size,
        errorRate,
        avgResponseTimeMs,
      },
      timeseries: Array.from(bucketMap.values()),
      topPaths,
      topReferrers,
      statusBreakdown,
    });
  }),
);

app.use("/p/:slug", (req: Request & { rawBody?: Buffer }, res) => {
  const project = getProjectBySlugOrId(req.params.slug || "");
  if (!project) {
    res.status(404).json({ error: "Project proxy route not found." });
    return;
  }
  if (!project.currentHostPort || project.currentDeploymentStatus !== "success") {
    res.status(503).json({
      error: `${project.name} does not have an active running deployment.`,
    });
    return;
  }

  const upstreamPath = req.url || "/";
  const startedAt = Date.now();
  const headers: http.OutgoingHttpHeaders = { ...req.headers };
  delete headers.host;
  headers["x-forwarded-host"] = req.get("host") || "";
  headers["x-forwarded-proto"] = req.protocol;

  const proxyReq = http.request(
    {
      hostname: "127.0.0.1",
      port: project.currentHostPort,
      path: upstreamPath,
      method: req.method,
      headers,
      timeout: 15_000,
    },
    (proxyRes) => {
      const statusCode = proxyRes.statusCode || 200;
      res.writeHead(statusCode, proxyRes.headers);
      proxyRes.pipe(res);

      proxyRes.on("end", () => {
        recordProjectAnalytics({
          projectId: project.id,
          path: (upstreamPath.split("?")[0] || "/"),
          method: req.method,
          statusCode,
          responseTimeMs: Date.now() - startedAt,
          userAgent: req.get("user-agent") || "",
          referrer: normalizeReferrer(req.get("referer")),
          ipHash: hashVisitorIp(req),
        });
      });
    },
  );

  proxyReq.on("error", () => {
    const duration = Date.now() - startedAt;
    recordProjectAnalytics({
      projectId: project.id,
      path: (upstreamPath.split("?")[0] || "/"),
      method: req.method,
      statusCode: 502,
      responseTimeMs: duration,
      userAgent: req.get("user-agent") || "",
      referrer: normalizeReferrer(req.get("referer")),
      ipHash: hashVisitorIp(req),
    });
    if (!res.headersSent) {
      res.status(502).json({ error: `Could not reach ${project.name} container on port ${project.currentHostPort}.` });
    }
  });

  if (req.rawBody && req.rawBody.length > 0 && req.method !== "GET" && req.method !== "HEAD") {
    proxyReq.write(req.rawBody);
    proxyReq.end();
  } else if (req.method !== "GET" && req.method !== "HEAD") {
    req.pipe(proxyReq);
  } else {
    proxyReq.end();
  }
});

// GitHub webhook

function verifyHmacSha256Signature(rawBody: Buffer, signature: string, secret: string): boolean {
  if (!signature || !secret) return false;
  const digest = `sha256=${crypto.createHmac("sha256", secret).update(rawBody).digest("hex")}`;
  const sigBuf = Buffer.from(signature);
  const digBuf = Buffer.from(digest);
  return sigBuf.length === digBuf.length && crypto.timingSafeEqual(sigBuf, digBuf);
}

function handleWebhookPushDeployment(project: ProjectRecord, payload: GitHubPushPayload, res: Response): void {
  const branchRef = payload.ref || "";
  if (payload.deleted || !branchRef.startsWith("refs/heads/")) {
    res.status(202).json({ ok: true, ignored: true, reason: "Not a branch push." });
    return;
  }

  if (!project.autoDeploy) {
    res.status(202).json({
      ok: true,
      ignored: true,
      reason: `Auto-deploy on push is disabled for ${project.name}.`,
    });
    return;
  }

  const branch = branchRef.slice("refs/heads/".length);
  const trackedBranch = project.branch || "main";
  if (branch !== trackedBranch) {
    res.status(202).json({
      ok: true,
      ignored: true,
      reason: `Push was to "${branch}", but the project tracks "${trackedBranch}".`,
    });
    return;
  }

  if (isProjectDeploying(project.id)) {
    res.status(202).json({
      ok: true,
      ignored: true,
      reason: `A deployment for ${project.name} is already running; skipping duplicate webhook trigger.`,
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
}

app.post(
  "/api/webhooks/github/:projectId",
  asyncHandler(async (req, res) => {
    const projectId = parseId(req.params.projectId, "project id");
    let project = getProjectOrThrow(projectId);

    if (!project.webhookSecret) {
      const generated = crypto.randomBytes(16).toString("hex");
      db.prepare("UPDATE projects SET webhook_secret = ? WHERE id = ?").run(generated, projectId);
      project = getProjectOrThrow(projectId);
    }

    const signature = req.get("x-hub-signature-256") || "";
    const rawBody = (req as Request & { rawBody?: Buffer }).rawBody ?? Buffer.from("");

    if (!verifyHmacSha256Signature(rawBody, signature, project.webhookSecret!)) {
      throw new HttpError(401, "Invalid GitHub webhook signature.");
    }

    const event = (req.get("x-github-event") || "").toLowerCase();
    if (event === "ping") {
      res.status(200).json({ ok: true });
      return;
    }
    if (event && event !== "push") {
      res.status(202).json({ ok: true, ignored: true, reason: `Unsupported event: ${event}` });
      return;
    }

    const payload = (req.body || {}) as GitHubPushPayload;
    handleWebhookPushDeployment(project, payload, res);
  }),
);

app.post(
  "/api/webhooks/github",
  asyncHandler(async (req, res) => {
    const event = (req.get("x-github-event") || "").toLowerCase();
    const payload = (req.body || {}) as GitHubPushPayload;
    const parsedRepo = normalizeGitHubUrl(
      payload?.repository?.html_url || payload?.repository?.clone_url || "",
    );
    const matchedProject = parsedRepo ? getProjectByRepoUrl(parsedRepo.repoUrl) : undefined;
    const expectedSecret = matchedProject?.webhookSecret || GITHUB_WEBHOOK_SECRET;

    if (expectedSecret) {
      const signature = req.get("x-hub-signature-256") || "";
      const rawBody = (req as Request & { rawBody?: Buffer }).rawBody ?? Buffer.from("");
      const candidates = [matchedProject?.webhookSecret, GITHUB_WEBHOOK_SECRET].filter(
        (s): s is string => Boolean(s),
      );

      const valid = candidates.some((secret) => verifyHmacSha256Signature(rawBody, signature, secret));
      if (!valid) {
        throw new HttpError(401, "Invalid GitHub webhook signature.");
      }
    }

    if (event === "ping") {
      res.status(200).json({ ok: true, message: "pong" });
      return;
    }
    if (event && event !== "push") {
      res.status(202).json({ ok: true, ignored: true, reason: `Unsupported event: ${event}` });
      return;
    }

    if (!parsedRepo) {
      throw new HttpError(400, "Webhook payload does not include a valid GitHub repository URL.");
    }

    const project = matchedProject ?? getProjectByRepoUrl(parsedRepo.repoUrl);
    if (!project) {
      throw new HttpError(
        404,
        `No connected project matches ${parsedRepo.owner}/${parsedRepo.repo}. Add the repository in the portal first.`,
      );
    }

    handleWebhookPushDeployment(project, payload, res);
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

io.use((socket, next) => {
  const handshakeAuthToken =
    typeof socket.handshake.auth?.token === "string" ? socket.handshake.auth.token.trim() : "";
  const rawAuthHeader = handshakeAuthToken
    ? handshakeAuthToken.toLowerCase().startsWith("bearer ")
      ? handshakeAuthToken
      : `Bearer ${handshakeAuthToken}`
    : socket.handshake.headers.authorization;
  const user = getAuthenticatedUserFromAuthHeader(rawAuthHeader);
  if (!user) {
    next(new Error("Authentication required."));
    return;
  }
  next();
});

io.on("connection", (socket) => {
  socket.emit("server:hello", {
    message: "Connected to DeployDeck",
    time: nowIso(),
    dockerSocket: DOCKER_SOCKET,
  });
});

const IS_TEST_ENV = process.env.NODE_ENV === "test";

const statsTimer = IS_TEST_ENV
  ? null
  : setInterval(() => {
      if (io.engine.clientsCount === 0) return;
      buildStats()
        .then((stats) => io.emit("stats", stats))
        .catch((error) => console.error("[stats] broadcast failed:", errorMessage(error)));
    }, 4_000);
statsTimer?.unref();

const lastKnownRunningProjects = new Map<number, string>();

async function monitorManagedContainers(): Promise<void> {
  const status = await getDockerStatus();
  if (!status.available) return;

  try {
    const containers = await docker.listContainers({
      all: true,
      filters: { label: ["devportal.managed=true"] },
    });

    const currentlyRunning = new Map<number, string>();
    const exitedByProject = new Map<number, Docker.ContainerInfo>();

    for (const c of containers) {
      const pid = Number(c.Labels?.["devportal.project"]);
      if (!Number.isInteger(pid) || pid <= 0) continue;
      if (c.State === "running") {
        currentlyRunning.set(pid, c.Id);
      } else if (!exitedByProject.has(pid)) {
        exitedByProject.set(pid, c);
      }
    }

    for (const [pid, prevCid] of lastKnownRunningProjects.entries()) {
      if (!currentlyRunning.has(pid) && !isProjectDeploying(pid)) {
        const proj = getProject(pid);
        const stoppedInfo = exitedByProject.get(pid);
        if (proj && (!stoppedInfo || stoppedInfo.Id === prevCid || stoppedInfo.State !== "running")) {
          dispatchNotificationWebhooks("container_stop", proj.id, {
            projectName: proj.name,
            branch: proj.branch,
            status: stoppedInfo?.State ? `Exited (${stoppedInfo.State})` : "Stopped",
            details: stoppedInfo?.Status || `Container ${prevCid.slice(0, 12)} stopped unexpectedly.`,
          });
        }
      }
    }

    lastKnownRunningProjects.clear();
    for (const [pid, cid] of currentlyRunning.entries()) {
      lastKnownRunningProjects.set(pid, cid);
    }
  } catch {
    // Ignore transient docker polling failures.
  }
}

const containerWatchTimer = IS_TEST_ENV
  ? null
  : setInterval(() => {
      void monitorManagedContainers();
    }, 15_000);
containerWatchTimer?.unref();

export { app, httpServer, db, runCaddySync };

export function startServer(port = PORT, host = HOST): http.Server {
  return httpServer.listen(port, host, () => {
    console.log(`DeployDeck backend listening on http://${host}:${PORT}`);
    console.log(`Data: ${DATA_DIR} | Docker: ${DOCKER_SOCKET}`);
    void runCaddySync().then(({ result, baseDomain }) => {
      console.log(
        `[caddy] baseDomain=${baseDomain} (${result.method}): ${result.message}`,
      );
    });
  });
}

function shutdown(signal: string): void {
  console.log(`\n${signal} received, shutting down DeployDeck...`);
  if (statsTimer) clearInterval(statsTimer);
  if (containerWatchTimer) clearInterval(containerWatchTimer);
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

if (!IS_TEST_ENV) {
  startServer();

  process.on("unhandledRejection", (reason) => {
    console.error("[unhandledRejection]", reason);
  });

  process.on("uncaughtException", (error) => {
    console.error("[uncaughtException]", error);
  });

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

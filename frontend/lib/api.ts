import type {
  AuthStatusResponse,
  AuthUser,
  CommitsResponse,
  ContainersResponse,
  CreateProjectPayload,
  Deployment,
  DeploymentLogsResponse,
  DomainVerifyResponse,
  EnvVar,
  GitHubConnectionStatus,
  GitHubRepoItem,
  NotificationItem,
  NotificationWebhook,
  Project,
  ProjectAnalyticsResponse,
  ProjectDomain,
  ProjectEnvResponse,
  ProjectOverviewResponse,
  RuntimeLogsResponse,
  ServerStats,
  SettingsResponse,
  SystemMetrics,
  UpdateProjectPayload,
} from "./types";

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

/**
 * Resolves the backend at runtime from the browser hostname. This keeps the app
 * working on an EC2 public IP / DNS name without any hardcoded localhost URL.
 * NEXT_PUBLIC_API_URL is an optional build-time override.
 */
export function getApiBase(): string {
  const override = process.env.NEXT_PUBLIC_API_URL?.trim().replace(/\/+$/, "");
  if (override) return override;

  if (typeof window !== "undefined") {
    if (window.location.protocol === "https:") {
      return window.location.origin;
    }
    return `http://${window.location.hostname}:4000`;
  }

  // Only used during server-side rendering; no data fetching happens there.
  return "http://127.0.0.1:4000";
}

export function getSocketUrl(): string {
  return getApiBase();
}

export function runtimeHostname(): string {
  if (typeof window === "undefined") return "";
  return window.location.hostname;
}

export function deployedAppUrl(hostPort: number | null | undefined): string | null {
  if (!hostPort) return null;
  const host = runtimeHostname();
  if (!host) return null;
  return `http://${host}:${hostPort}`;
}

export function resolveProjectLiveUrls(
  publicUrl: string | null | undefined,
  hostPort: number | null | undefined,
  customDomain?: string | null,
): { primaryUrl: string | null; fallbackUrl: string | null } {
  const fallbackUrl = deployedAppUrl(hostPort);
  const customUrl = customDomain?.trim() ? `https://${customDomain.trim().toLowerCase()}` : null;
  const primaryUrl = customUrl || publicUrl?.trim() || fallbackUrl;
  return {
    primaryUrl: primaryUrl || null,
    fallbackUrl: fallbackUrl && fallbackUrl !== primaryUrl ? fallbackUrl : null,
  };
}

export function projectProxyUrl(slugOrId: string | number): string {
  return `${getApiBase()}/p/${encodeURIComponent(String(slugOrId))}/`;
}

export function analyticsScriptTag(projectId: number): string {
  return `<script src="${getApiBase()}/analytics.js" data-project="${projectId}"></script>`;
}

function networkError(base: string, error: unknown): ApiError {
  const detail = error instanceof Error ? error.message : String(error);
  return new ApiError(
    `Cannot reach the DeployDeck API at ${base}. Make sure the backend is running on port 4000 and reachable from this browser. (${detail})`,
    0,
  );
}

let memoryAuthToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setApiAuthToken(token: string | null): void {
  memoryAuthToken = token;
}

export function getApiAuthToken(): string | null {
  return memoryAuthToken;
}

export function setApiUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const base = getApiBase();
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (memoryAuthToken && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${memoryAuthToken}`);
  }

  let response: Response;
  try {
    response = await fetch(`${base}${path}`, {
      ...init,
      headers,
      credentials: "omit",
      cache: "no-store",
    });
  } catch (error) {
    throw networkError(base, error);
  }

  const text = await response.text();
  let payload: unknown = null;

  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = text;
    }
  }

  if (!response.ok) {
    if (
      response.status === 401 &&
      path !== "/api/auth/login" &&
      path !== "/api/auth/register"
    ) {
      memoryAuthToken = null;
      unauthorizedHandler?.();
    }

    const message =
      payload &&
      typeof payload === "object" &&
      "error" in payload &&
      typeof (payload as { error?: unknown }).error === "string"
        ? (payload as { error: string }).error
        : `Request failed with status ${response.status}.`;

    throw new ApiError(message, response.status);
  }

  return payload as T;
}

export const api = {
  getAuthStatus: () => request<AuthStatusResponse>("/api/auth/status"),

  setupAdmin: (input: { username: string; password: string }) =>
    request<{ user: AuthUser }>("/api/auth/setup", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  login: (input: { id: string; password: string }) =>
    request<{ token: string; expiresIn: number; user: AuthUser }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ id: input.id, username: input.id, password: input.password }),
    }),

  register: (input: { username: string; password: string; inviteCode?: string }) =>
    request<{ token: string; expiresIn: number; user: AuthUser }>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  logout: (tokenOverride?: string) =>
    request<{ ok: boolean }>("/api/auth/logout", {
      method: "POST",
      headers: tokenOverride ? { Authorization: `Bearer ${tokenOverride}` } : undefined,
    }),

  getMe: () => request<{ user: AuthUser }>("/api/auth/me"),

  getGitHubStatus: () => request<GitHubConnectionStatus>("/api/github/status"),

  getGitHubRepos: () => request<GitHubRepoItem[]>("/api/github/repos"),

  disconnectGitHub: () => request<{ ok: boolean }>("/api/github/disconnect", { method: "POST" }),

  getGitHubConnectUrl: () => request<{ url: string }>("/api/github/connect-url"),

  getStats: () => request<ServerStats>("/api/stats"),

  getSystemMetrics: () => request<SystemMetrics>("/api/system/metrics"),

  pruneDockerSystem: () =>
    request<{ ok: boolean; reclaimedSpace: string; output: string; message: string }>(
      "/api/system/docker-prune",
      { method: "POST" },
    ),

  getProjects: () => request<Project[]>("/api/projects"),

  createProject: (input: CreateProjectPayload) =>
    request<Project>("/api/projects", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  updateProject: (id: number, input: UpdateProjectPayload) =>
    request<Project>(`/api/projects/${id}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),

  updateProjectDomain: (id: number, customDomain: string | null) =>
    request<{ project: Project }>(`/api/projects/${id}/domain`, {
      method: "PUT",
      body: JSON.stringify({ customDomain }),
    }),

  rotateWebhookSecret: (id: number) =>
    request<{ project: Project; webhookSecret: string }>(`/api/projects/${id}/webhook-secret/rotate`, {
      method: "POST",
    }),

  registerProjectWebhook: (id: number, input?: { webhookUrl?: string }) =>
    request<{ ok: boolean; hookId: number; webhookUrl: string; updated: boolean }>(
      `/api/projects/${id}/webhook/register`,
      {
        method: "POST",
        body: JSON.stringify(input ?? {}),
      },
    ),

  deleteProject: (id: number) =>
    request<{ ok: boolean; message: string }>(`/api/projects/${id}`, {
      method: "DELETE",
    }),

  bulkDeleteProjects: (ids: Array<number | string>) =>
    request<{ deleted: string[]; failed: Array<{ id: string; error: string }> }>(
      "/api/projects/bulk-delete",
      {
        method: "POST",
        body: JSON.stringify({ ids: ids.map((id) => String(id)) }),
      },
    ),

  getProjectOverview: (id: number) =>
    request<ProjectOverviewResponse>(`/api/projects/${id}/overview`),

  projectContainerAction: (id: number, action: "start" | "stop" | "restart") =>
    request<{ ok: boolean; message: string }>(`/api/projects/${id}/container/${action}`, {
      method: "POST",
    }),

  restartProject: (id: number) =>
    request<{ ok: boolean; message: string }>(`/api/projects/${id}/restart`, {
      method: "POST",
    }),

  stopProject: (id: number) =>
    request<{ ok: boolean; message: string }>(`/api/projects/${id}/stop`, {
      method: "POST",
    }),

  getProjectRuntimeLogs: (id: number, tail = 200) =>
    request<RuntimeLogsResponse>(`/api/projects/${id}/runtime-logs?tail=${encodeURIComponent(String(tail))}`),

  getProjectRuntimeLogsStreamUrl: (id: number, tail = 100) =>
    `${getApiBase()}/api/projects/${id}/runtime-logs/stream?tail=${encodeURIComponent(String(tail))}`,

  getProjectDeployments: (id: number, limit = 100) =>
    request<Deployment[]>(`/api/projects/${id}/deployments?limit=${encodeURIComponent(String(limit))}`),

  getProjectAnalytics: (id: number, range: "24h" | "7d" | "30d" = "24h") =>
    request<ProjectAnalyticsResponse>(`/api/projects/${id}/analytics?range=${range}`),

  getProjectDomains: (id: number) => request<ProjectDomain[]>(`/api/projects/${id}/domains`),

  addProjectDomain: (id: number, input: { domain: string; sslEnabled?: boolean }) =>
    request<ProjectDomain>(`/api/projects/${id}/domains`, {
      method: "POST",
      body: JSON.stringify(input),
    }),

  deleteProjectDomain: (id: number, domainId: number) =>
    request<{ ok: boolean }>(`/api/projects/${id}/domains/${domainId}`, {
      method: "DELETE",
    }),

  verifyProjectDomain: (id: number, domainId: number) =>
    request<DomainVerifyResponse>(`/api/projects/${id}/domains/${domainId}/verify`),

  getCommits: (id: number) => request<CommitsResponse>(`/api/projects/${id}/commits`),

  getProjectEnv: (id: number) => request<ProjectEnvResponse>(`/api/projects/${id}/env`),

  saveProjectEnv: (id: number, vars: EnvVar[]) =>
    request<ProjectEnvResponse>(`/api/projects/${id}/env`, {
      method: "PUT",
      body: JSON.stringify({ vars }),
    }),

  deployProject: (
    id: number,
    input?: { commitSha?: string | null; commitMessage?: string | null; noCache?: boolean },
  ) =>
    request<{ deployment: Deployment }>(`/api/projects/${id}/deploy`, {
      method: "POST",
      body: JSON.stringify(input ?? {}),
    }),

  getDeployments: (limit = 100) =>
    request<Deployment[]>(`/api/deployments?limit=${encodeURIComponent(String(limit))}`),

  getDeploymentLogs: (id: number) =>
    request<DeploymentLogsResponse>(`/api/deployments/${id}/logs`),

  deleteDeployment: (id: number) =>
    request<{ ok: boolean; message: string }>(`/api/deployments/${id}`, {
      method: "DELETE",
    }),

  rollbackDeployment: (id: number) =>
    request<{ ok: boolean; deployment: Deployment; message: string }>(
      `/api/deployments/${id}/rollback`,
      { method: "POST" },
    ),

  rollbackProjectDeployment: (projectId: number, deploymentId: number) =>
    request<{ ok: boolean; deployment: Deployment; message: string }>(
      `/api/projects/${projectId}/deployments/${deploymentId}/rollback`,
      { method: "POST" },
    ),

  getNotificationWebhooks: (projectId?: number | "global") =>
    request<NotificationWebhook[]>(
      projectId !== undefined
        ? `/api/notification-webhooks?projectId=${encodeURIComponent(String(projectId))}`
        : "/api/notification-webhooks",
    ),

  createNotificationWebhook: (input: {
    projectId?: number | null;
    name?: string;
    provider?: string;
    url: string;
    onSuccess?: boolean;
    onFailure?: boolean;
    onContainerStop?: boolean;
    enabled?: boolean;
  }) =>
    request<NotificationWebhook>("/api/notification-webhooks", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  updateNotificationWebhook: (
    id: number,
    input: Partial<{
      name: string;
      provider: string;
      url: string;
      onSuccess: boolean;
      onFailure: boolean;
      onContainerStop: boolean;
      enabled: boolean;
    }>,
  ) =>
    request<NotificationWebhook>(`/api/notification-webhooks/${id}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),

  deleteNotificationWebhook: (id: number) =>
    request<{ ok: boolean }>(`/api/notification-webhooks/${id}`, {
      method: "DELETE",
    }),

  testNotificationWebhook: (id: number) =>
    request<{ ok: boolean; statusCode: number; message: string }>(
      `/api/notification-webhooks/${id}/test`,
      { method: "POST" },
    ),

  pruneDockerImages: () =>
    request<{ ok: boolean; reclaimedSpace: string; output: string; message: string }>(
      "/api/docker/prune",
      { method: "POST" },
    ),

  getContainers: () => request<ContainersResponse>("/api/containers"),

  containerAction: (id: string, action: "start" | "stop" | "restart") =>
    request<{ ok: boolean; message: string }>(`/api/containers/${encodeURIComponent(id)}/${action}`, {
      method: "POST",
    }),

  deleteContainer: (id: string) =>
    request<{ ok: boolean; message: string }>(`/api/containers/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  getNotifications: () => request<NotificationItem[]>("/api/notifications"),

  markAllNotificationsRead: () =>
    request<{ ok: boolean }>("/api/notifications/read-all", { method: "POST" }),

  markNotificationRead: (id: number) =>
    request<{ ok: boolean }>(`/api/notifications/${id}/read`, { method: "POST" }),

  clearNotifications: () =>
    request<{ ok: boolean }>("/api/notifications", { method: "DELETE" }),

  getSettings: () => request<SettingsResponse>("/api/settings"),
};

import type {
  CommitsResponse,
  ContainersResponse,
  CreateProjectPayload,
  Deployment,
  DeploymentLogsResponse,
  EnvVar,
  NotificationItem,
  Project,
  ProjectEnvResponse,
  ServerStats,
  SettingsResponse,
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

function networkError(base: string, error: unknown): ApiError {
  const detail = error instanceof Error ? error.message : String(error);
  return new ApiError(
    `Cannot reach the DeployDeck API at ${base}. Make sure the backend is running on port 4000 and reachable from this browser. (${detail})`,
    0,
  );
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const base = getApiBase();
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(`${base}${path}`, {
      ...init,
      headers,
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
  getStats: () => request<ServerStats>("/api/stats"),

  getProjects: () => request<Project[]>("/api/projects"),

  createProject: (input: CreateProjectPayload) =>
    request<Project>("/api/projects", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  deleteProject: (id: number) =>
    request<{ ok: boolean; message: string }>(`/api/projects/${id}`, {
      method: "DELETE",
    }),

  getCommits: (id: number) => request<CommitsResponse>(`/api/projects/${id}/commits`),

  getProjectEnv: (id: number) => request<ProjectEnvResponse>(`/api/projects/${id}/env`),

  saveProjectEnv: (id: number, vars: EnvVar[]) =>
    request<ProjectEnvResponse>(`/api/projects/${id}/env`, {
      method: "PUT",
      body: JSON.stringify({ vars }),
    }),

  deployProject: (
    id: number,
    input?: { commitSha?: string | null; commitMessage?: string | null },
  ) =>
    request<{ deployment: Deployment }>(`/api/projects/${id}/deploy`, {
      method: "POST",
      body: JSON.stringify(input ?? {}),
    }),

  getDeployments: (limit = 100) =>
    request<Deployment[]>(`/api/deployments?limit=${encodeURIComponent(String(limit))}`),

  getDeploymentLogs: (id: number) =>
    request<DeploymentLogsResponse>(`/api/deployments/${id}/logs`),

  rollbackDeployment: (id: number) =>
    request<{ ok: boolean; deployment: Deployment; message: string }>(
      `/api/deployments/${id}/rollback`,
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

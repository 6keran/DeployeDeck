export interface DockerStatus {
  available: boolean;
  error: string | null;
  version: string | null;
  socket: string;
}

export interface ServerStats {
  hostname: string;
  platform: string;
  release: string;
  arch: string;
  nodeVersion: string;
  cpuCount: number;
  cpuUsage: number;
  loadAvg: number[];
  memoryTotal: number;
  memoryUsed: number;
  memoryFree: number;
  memoryUsage: number;
  uptime: number;
  processUptime: number;
  totalDeployments: number;
  successfulDeployments: number;
  failedDeployments: number;
  runningDeployments: number;
  queuedDeployments: number;
  runningContainers: number;
  docker: DockerStatus;
  serverTime: string;
}

export interface Project {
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

export type DeploymentStatus = "queued" | "running" | "success" | "failed";

export interface Deployment {
  id: number;
  projectId: number;
  projectName: string;
  imageBase: string;
  commitSha: string | null;
  commitMessage: string | null;
  branch: string;
  status: DeploymentStatus | string;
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

export interface ContainerPort {
  hostPort: number | null;
  containerPort: number;
  type: string;
}

export interface ContainerInfo {
  id: string;
  shortId: string;
  name: string;
  image: string;
  state: string;
  status: string;
  ports: ContainerPort[];
  createdAt: string;
  projectId: number | null;
  deploymentId: number | null;
  managed: boolean;
}

export interface ContainersResponse {
  containers: ContainerInfo[];
  dockerAvailable: boolean;
  error: string | null;
}

export interface NotificationItem {
  id: number;
  type: "success" | "error" | "info";
  title: string;
  message: string;
  deploymentId: number | null;
  read: boolean;
  createdAt: string;
}

export interface Commit {
  sha: string;
  shortSha: string;
  message: string;
  author: string;
  date: string;
  url: string;
}

export interface CommitsResponse {
  repo: string;
  branch: string;
  commits: Commit[];
  rateLimitRemaining: string | null;
}

export interface DeploymentLogsResponse {
  deployment: Deployment;
  logs: string;
  exists: boolean;
}

export interface SettingsResponse {
  server: {
    hostname: string;
    platform: string;
    release: string;
    arch: string;
    cpuCount: number;
    memoryTotal: number;
    nodeVersion: string;
    uptime: number;
  };
  docker: DockerStatus;
  config: {
    apiPort: number;
    bindHost: string;
    portRange: [number, number];
    dataDir: string;
    databasePath: string;
    logsDir: string;
    workspacesDir: string;
    githubTokenConfigured: boolean;
    webhookSecretConfigured: boolean;
    keepWorkspaces: boolean;
  };
}

export type ViewId = "dashboard" | "projects" | "containers" | "history" | "settings";

export type LogLevel = "info" | "stdout" | "stderr" | "success" | "error" | "warning";

export interface DeploymentLogEvent {
  deploymentId: number;
  line: string;
  level: LogLevel;
  timestamp: string;
}

export interface EnvVar {
  key: string;
  value: string;
}

export interface ProjectEnvResponse {
  projectId: number;
  vars: EnvVar[];
}

export interface CreateProjectPayload {
  name: string;
  repoUrl: string;
  branch: string;
  testCommand: string;
  dockerImage: string;
  containerPort: number;
  envVars?: EnvVar[];
}

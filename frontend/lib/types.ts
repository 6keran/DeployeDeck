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
  diskTotal: number | null;
  diskUsed: number | null;
  diskFree: number | null;
  diskUsage: number | null;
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

export interface VolumeMount {
  hostPath: string;
  containerPath: string;
}

export interface SystemMetrics {
  hostname: string;
  cpuPercent: number;
  cpuCount: number;
  ramUsed: number;
  ramTotal: number;
  ramPercent: number;
  diskUsed: number | null;
  diskTotal: number | null;
  diskFree: number | null;
  diskPercent: number | null;
  runningContainers: number;
  dockerAvailable: boolean;
  uptime: number;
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

export interface AuthUser {
  id: number | string;
  username: string;
  role: string;
  createdAt: string;
}

export interface AuthStatusResponse {
  initialized: boolean;
  user: AuthUser | null;
}

export interface GitHubConnectionStatus {
  connected: boolean;
  username?: string;
  avatarUrl?: string;
  oauthConfigured?: boolean;
}

export interface GitHubRepoItem {
  id: number;
  name: string;
  full_name: string;
  private: boolean;
  default_branch: string;
  clone_url: string;
  html_url: string;
  updated_at: string;
}

export interface ContainerStats {
  cpuPerc: string;
  memUsage: string;
  memPerc: string;
  netIo: string;
  blockIo: string;
  pids: string;
  cpuPercent: number;
  memPercent: number;
}

export interface ProjectOverviewResponse {
  project: Project;
  activeDeployment: Deployment | null;
  latestDeployment: Deployment | null;
  currentDeployment: Deployment | null;
  dockerAvailable: boolean;
  container: (ContainerInfo & { startedAt: string | null }) | null;
  containerStats: ContainerStats | null;
}

export interface RuntimeLogsResponse {
  logs: string;
  containerId: string | null;
  containerState: string | null;
  exists: boolean;
  dockerAvailable: boolean;
  error: string | null;
}

export interface ProjectAnalyticsResponse {
  range: "24h" | "7d" | "30d";
  summary: {
    totalRequests: number;
    uniqueVisitors: number;
    errorRate: number;
    avgResponseTimeMs: number;
  };
  timeseries: Array<{ label: string; requests: number; errors: number }>;
  topPaths: Array<{ path: string; count: number; avgResponseTimeMs: number }>;
  topReferrers: Array<{ referrer: string; count: number }>;
  statusBreakdown: {
    s2xx: number;
    s3xx: number;
    s4xx: number;
    s5xx: number;
  };
}

export interface ProjectDomain {
  id: number;
  projectId: number;
  domain: string;
  sslEnabled: boolean;
  createdAt: string;
}

export interface DomainVerifyResponse {
  domain: string;
  resolvedIps: string[];
  serverPublicIp: string | null;
  matchesServer: boolean;
  error: string | null;
}

export interface NotificationWebhook {
  id: number;
  projectId: number | null;
  name: string;
  provider: "discord" | "slack" | "custom" | string;
  url: string;
  onSuccess: boolean;
  onFailure: boolean;
  onContainerStop: boolean;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UpdateProjectPayload {
  name?: string;
  branch?: string;
  rootDir?: string;
  dockerfilePath?: string;
  containerPort?: number;
  hostPort?: number | null;
  testCommand?: string;
  dockerImage?: string;
  restartPolicy?: string;
  useBuildCache?: boolean;
  autoDeploy?: boolean;
  volumes?: VolumeMount[];
  healthCheckPath?: string;
  healthCheckTimeout?: number;
  customDockerfile?: string | null;
  customDomain?: string | null;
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
    baseDomain?: string;
    enableHttps?: boolean;
    portalUrl?: string;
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
  customDockerfile?: string | null;
  customDomain?: string | null;
  envVars?: EnvVar[];
  volumes?: VolumeMount[];
}

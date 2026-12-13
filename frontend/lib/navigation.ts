import {
  Container,
  FolderGit2,
  History,
  LayoutDashboard,
  Settings,
  type LucideIcon,
} from "lucide-react";
import type { ViewId } from "./types";

export interface NavItem {
  id: ViewId;
  label: string;
  icon: LucideIcon;
}

export const NAV_ITEMS: NavItem[] = [
  { id: "dashboard", label: "Overview", icon: LayoutDashboard },
  { id: "projects", label: "Projects", icon: FolderGit2 },
  { id: "history", label: "Deployments", icon: History },
  { id: "containers", label: "Containers", icon: Container },
  { id: "settings", label: "Settings", icon: Settings },
];

export const VIEW_META: Record<
  ViewId,
  { label: string; title: string; description: string }
> = {
  dashboard: {
    label: "Overview",
    title: "Overview",
    description: "Deployment activity, pipeline health and host telemetry at a glance.",
  },
  projects: {
    label: "Projects",
    title: "Projects",
    description: "GitHub repositories connected to this deployment console.",
  },
  history: {
    label: "Deployments",
    title: "Deployments",
    description: "Build history, streamed logs and image rollbacks.",
  },
  containers: {
    label: "Containers",
    title: "Containers",
    description: "Docker workloads running on this host, with direct controls.",
  },
  settings: {
    label: "Settings",
    title: "Settings",
    description: "Runtime configuration, integration endpoints and storage paths.",
  },
};

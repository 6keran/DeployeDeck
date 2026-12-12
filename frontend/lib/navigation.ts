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
  shortLabel: string;
  icon: LucideIcon;
}

export const NAV_ITEMS: NavItem[] = [
  { id: "dashboard", label: "Dashboard", shortLabel: "Dashboard", icon: LayoutDashboard },
  { id: "projects", label: "Projects", shortLabel: "Projects", icon: FolderGit2 },
  { id: "containers", label: "Containers", shortLabel: "Containers", icon: Container },
  { id: "history", label: "Deployment History", shortLabel: "History", icon: History },
  { id: "settings", label: "Settings", shortLabel: "Settings", icon: Settings },
];

export const VIEW_META: Record<
  ViewId,
  { title: string; subtitle: string; eyebrow: string }
> = {
  dashboard: {
    title: "Mission Control",
    subtitle: "Live overview of your deployments, containers and build fleet.",
    eyebrow: "Dashboard",
  },
  projects: {
    title: "Projects",
    subtitle: "Connect GitHub repositories and ship them with one click.",
    eyebrow: "Repositories",
  },
  containers: {
    title: "Containers",
    subtitle: "Inspect and operate every Docker container on this host.",
    eyebrow: "Docker Engine",
  },
  history: {
    title: "Deployment History",
    subtitle: "Audit every build, stream historical logs or roll back safely.",
    eyebrow: "CI/CD",
  },
  settings: {
    title: "Settings & Integrations",
    subtitle: "Runtime configuration, webhooks and server connections.",
    eyebrow: "Control Plane",
  },
};

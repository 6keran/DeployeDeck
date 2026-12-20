import { titleCase } from "@/lib/format";

const STATUS_STYLES: Record<
  string,
  { badge: string; dot: string; pulse: boolean; label: string }
> = {
  live: {
    badge: "border-emerald-500/25 bg-emerald-500/[0.1] text-emerald-400",
    dot: "bg-emerald-400",
    pulse: false,
    label: "Live",
  },
  success: {
    badge: "border-emerald-500/25 bg-emerald-500/[0.1] text-emerald-400",
    dot: "bg-emerald-400",
    pulse: false,
    label: "Live",
  },
  running: {
    badge: "border-warn/25 bg-warn/[0.1] text-warn",
    dot: "bg-warn",
    pulse: true,
    label: "Building",
  },
  queued: {
    badge: "border-warn/25 bg-warn/[0.1] text-warn",
    dot: "bg-warn",
    pulse: true,
    label: "Building",
  },
  building: {
    badge: "border-warn/25 bg-warn/[0.1] text-warn",
    dot: "bg-warn",
    pulse: true,
    label: "Building",
  },
  failed: {
    badge: "border-danger/25 bg-danger/[0.1] text-danger",
    dot: "bg-danger",
    pulse: false,
    label: "Failed",
  },
  exited: {
    badge: "border-line bg-white/[0.04] text-muted",
    dot: "bg-dim",
    pulse: false,
    label: "Stopped",
  },
  stopped: {
    badge: "border-line bg-white/[0.04] text-muted",
    dot: "bg-dim",
    pulse: false,
    label: "Stopped",
  },
  paused: {
    badge: "border-warn/25 bg-warn/[0.1] text-warn",
    dot: "bg-warn",
    pulse: false,
    label: "Paused",
  },
  restarting: {
    badge: "border-warn/25 bg-warn/[0.1] text-warn",
    dot: "bg-warn",
    pulse: true,
    label: "Building",
  },
  created: {
    badge: "border-line bg-white/[0.04] text-muted",
    dot: "bg-dim",
    pulse: false,
    label: "Created",
  },
  dead: {
    badge: "border-danger/25 bg-danger/[0.1] text-danger",
    dot: "bg-danger",
    pulse: false,
    label: "Failed",
  },
  idle: {
    badge: "border-line bg-white/[0.04] text-muted",
    dot: "bg-dim",
    pulse: false,
    label: "Stopped",
  },
};

export default function StatusBadge({
  status,
  className = "",
}: {
  status?: string | null;
  className?: string;
}) {
  const key = (status || "idle").toLowerCase();
  const style = STATUS_STYLES[key] ?? {
    badge: "border-line bg-white/[0.04] text-muted",
    dot: "bg-dim",
    pulse: false,
    label: titleCase(key),
  };

  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-0.5 text-[12px] font-medium ${style.badge} ${className}`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${style.dot} ${
          style.pulse ? "animate-pulse motion-reduce:animate-none" : ""
        }`}
      />
      {style.label}
    </span>
  );
}

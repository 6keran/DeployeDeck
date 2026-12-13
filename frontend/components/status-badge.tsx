import { titleCase } from "@/lib/format";

const STATUS_STYLES: Record<
  string,
  { badge: string; dot: string; pulse: boolean; label: string }
> = {
  success: {
    badge: "border-accent/20 bg-accent/[0.08] text-accent",
    dot: "bg-accent",
    pulse: false,
    label: "Success",
  },
  running: {
    badge: "border-sky-400/20 bg-sky-400/[0.08] text-sky-300",
    dot: "bg-sky-400",
    pulse: true,
    label: "Running",
  },
  queued: {
    badge: "border-warn/20 bg-warn/[0.08] text-warn",
    dot: "bg-warn",
    pulse: true,
    label: "Queued",
  },
  building: {
    badge: "border-sky-400/20 bg-sky-400/[0.08] text-sky-300",
    dot: "bg-sky-400",
    pulse: true,
    label: "Building",
  },
  failed: {
    badge: "border-danger/20 bg-danger/[0.08] text-danger",
    dot: "bg-danger",
    pulse: false,
    label: "Failed",
  },
  exited: {
    badge: "border-line bg-white/[0.035] text-muted",
    dot: "bg-dim",
    pulse: false,
    label: "Exited",
  },
  stopped: {
    badge: "border-line bg-white/[0.035] text-muted",
    dot: "bg-dim",
    pulse: false,
    label: "Stopped",
  },
  paused: {
    badge: "border-warn/20 bg-warn/[0.08] text-warn",
    dot: "bg-warn",
    pulse: false,
    label: "Paused",
  },
  restarting: {
    badge: "border-warn/20 bg-warn/[0.08] text-warn",
    dot: "bg-warn",
    pulse: true,
    label: "Restarting",
  },
  created: {
    badge: "border-sky-400/20 bg-sky-400/[0.08] text-sky-300",
    dot: "bg-sky-400",
    pulse: false,
    label: "Created",
  },
  dead: {
    badge: "border-danger/20 bg-danger/[0.08] text-danger",
    dot: "bg-danger",
    pulse: false,
    label: "Dead",
  },
  idle: {
    badge: "border-line bg-white/[0.03] text-muted",
    dot: "bg-dim",
    pulse: false,
    label: "Not deployed",
  },
};

export default function StatusBadge({
  status,
  className = "",
  pulse,
}: {
  status: string;
  className?: string;
  pulse?: boolean;
}) {
  const normalized = (status || "unknown").toLowerCase();
  const style = STATUS_STYLES[normalized] ?? {
    badge: "border-line bg-white/[0.035] text-muted",
    dot: "bg-dim",
    pulse: false,
    label: titleCase(normalized),
  };
  const shouldPulse = pulse ?? style.pulse;

  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2 py-[3px] text-[11px] font-medium leading-none ${style.badge} ${className}`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${style.dot} ${
          shouldPulse ? "animate-soft-pulse" : ""
        }`}
      />
      {style.label}
    </span>
  );
}

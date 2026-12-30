import { titleCase } from "@/lib/format";

const STATUS_STYLES: Record<
  string,
  { badge: string; dot: string; pulse: boolean; label: string }
> = {
  live: {
    badge: "border-[#22c55e]/25 bg-[#22c55e]/10 text-[#22c55e]",
    dot: "bg-[#22c55e]",
    pulse: false,
    label: "Live",
  },
  success: {
    badge: "border-[#22c55e]/25 bg-[#22c55e]/10 text-[#22c55e]",
    dot: "bg-[#22c55e]",
    pulse: false,
    label: "Live",
  },
  running: {
    badge: "border-[#eab308]/25 bg-[#eab308]/10 text-[#eab308]",
    dot: "bg-[#eab308]",
    pulse: true,
    label: "Building",
  },
  queued: {
    badge: "border-[#eab308]/25 bg-[#eab308]/10 text-[#eab308]",
    dot: "bg-[#eab308]",
    pulse: true,
    label: "Building",
  },
  building: {
    badge: "border-[#eab308]/25 bg-[#eab308]/10 text-[#eab308]",
    dot: "bg-[#eab308]",
    pulse: true,
    label: "Building",
  },
  failed: {
    badge: "border-[#ef4444]/25 bg-[#ef4444]/10 text-[#ef4444]",
    dot: "bg-[#ef4444]",
    pulse: false,
    label: "Failed",
  },
  exited: {
    badge: "border-line bg-raised text-muted",
    dot: "bg-[#71717a]",
    pulse: false,
    label: "Stopped",
  },
  stopped: {
    badge: "border-line bg-raised text-muted",
    dot: "bg-[#71717a]",
    pulse: false,
    label: "Stopped",
  },
  paused: {
    badge: "border-[#eab308]/25 bg-[#eab308]/10 text-[#eab308]",
    dot: "bg-[#eab308]",
    pulse: false,
    label: "Paused",
  },
  restarting: {
    badge: "border-[#eab308]/25 bg-[#eab308]/10 text-[#eab308]",
    dot: "bg-[#eab308]",
    pulse: true,
    label: "Building",
  },
  created: {
    badge: "border-line bg-raised text-muted",
    dot: "bg-[#71717a]",
    pulse: false,
    label: "Created",
  },
  dead: {
    badge: "border-[#ef4444]/25 bg-[#ef4444]/10 text-[#ef4444]",
    dot: "bg-[#ef4444]",
    pulse: false,
    label: "Failed",
  },
  idle: {
    badge: "border-line bg-raised text-muted",
    dot: "bg-[#71717a]",
    pulse: false,
    label: "Stopped",
  },
};

export default function StatusBadge({
  status,
  className = "",
  pulse,
}: {
  status?: string | null;
  className?: string;
  pulse?: boolean;
}) {
  const normalized = (status || "idle").toLowerCase();
  const style = STATUS_STYLES[normalized] ?? {
    badge: "border-line bg-raised text-muted",
    dot: "bg-[#71717a]",
    pulse: false,
    label: titleCase(normalized),
  };
  const shouldPulse = pulse ?? style.pulse;

  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border px-2 py-0.5 text-[11px] font-medium leading-4 ${style.badge} ${className}`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${style.dot} ${
          shouldPulse ? "animate-soft-pulse motion-reduce:animate-none" : ""
        }`}
      />
      {style.label}
    </span>
  );
}

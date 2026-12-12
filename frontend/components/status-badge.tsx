import { titleCase } from "@/lib/format";

const STATUS_STYLES: Record<
  string,
  { badge: string; dot: string; pulse: boolean; label: string }
> = {
  success: {
    badge: "border-emerald-500/25 bg-emerald-500/10 text-emerald-300",
    dot: "bg-emerald-400",
    pulse: false,
    label: "Success",
  },
  running: {
    badge: "border-sky-500/25 bg-sky-500/10 text-sky-300",
    dot: "bg-sky-400",
    pulse: true,
    label: "Running",
  },
  queued: {
    badge: "border-amber-500/25 bg-amber-500/10 text-amber-300",
    dot: "bg-amber-400",
    pulse: true,
    label: "Queued",
  },
  building: {
    badge: "border-sky-500/25 bg-sky-500/10 text-sky-300",
    dot: "bg-sky-400",
    pulse: true,
    label: "Building",
  },
  failed: {
    badge: "border-rose-500/25 bg-rose-500/10 text-rose-300",
    dot: "bg-rose-400",
    pulse: false,
    label: "Failed",
  },
  exited: {
    badge: "border-zinc-500/25 bg-zinc-500/10 text-zinc-400",
    dot: "bg-zinc-500",
    pulse: false,
    label: "Exited",
  },
  stopped: {
    badge: "border-zinc-500/25 bg-zinc-500/10 text-zinc-400",
    dot: "bg-zinc-500",
    pulse: false,
    label: "Stopped",
  },
  paused: {
    badge: "border-amber-500/25 bg-amber-500/10 text-amber-300",
    dot: "bg-amber-400",
    pulse: false,
    label: "Paused",
  },
  restarting: {
    badge: "border-amber-500/25 bg-amber-500/10 text-amber-300",
    dot: "bg-amber-400",
    pulse: true,
    label: "Restarting",
  },
  created: {
    badge: "border-sky-500/25 bg-sky-500/10 text-sky-300",
    dot: "bg-sky-400",
    pulse: false,
    label: "Created",
  },
  dead: {
    badge: "border-rose-500/25 bg-rose-500/10 text-rose-300",
    dot: "bg-rose-400",
    pulse: false,
    label: "Dead",
  },
};

export function statusTone(status: string): string {
  return STATUS_STYLES[status.toLowerCase()]?.badge ?? STATUS_STYLES.stopped.badge;
}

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
    badge: "border-zinc-500/25 bg-zinc-500/10 text-zinc-400",
    dot: "bg-zinc-500",
    pulse: false,
    label: titleCase(normalized),
  };
  const shouldPulse = pulse ?? style.pulse;

  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.1em] ${style.badge} ${className}`}
    >
      <span className="relative flex h-1.5 w-1.5">
        {shouldPulse ? (
          <span
            className={`absolute inline-flex h-full w-full animate-ping rounded-full ${style.dot} opacity-60`}
          />
        ) : null}
        <span className={`relative inline-flex h-1.5 w-1.5 rounded-full ${style.dot}`} />
      </span>
      {style.label}
    </span>
  );
}

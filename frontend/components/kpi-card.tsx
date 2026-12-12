"use client";

import { motion } from "framer-motion";
import type { LucideIcon } from "lucide-react";
import { AnimatedNumber } from "./animated-number";

type Accent = "emerald" | "sky" | "rose" | "amber";

const ACCENTS: Record<
  Accent,
  {
    icon: string;
    line: string;
    glow: string;
    value: string;
    hover: string;
  }
> = {
  emerald: {
    icon: "border-emerald-500/20 bg-emerald-500/10 text-emerald-400",
    line: "from-emerald-400/80 via-emerald-500/30 to-transparent",
    glow: "bg-emerald-500/10",
    value: "text-zinc-50",
    hover: "hover:border-emerald-500/25",
  },
  sky: {
    icon: "border-sky-500/20 bg-sky-500/10 text-sky-400",
    line: "from-sky-400/80 via-sky-500/30 to-transparent",
    glow: "bg-sky-500/10",
    value: "text-zinc-50",
    hover: "hover:border-sky-500/25",
  },
  rose: {
    icon: "border-rose-500/20 bg-rose-500/10 text-rose-400",
    line: "from-rose-400/80 via-rose-500/30 to-transparent",
    glow: "bg-rose-500/10",
    value: "text-zinc-50",
    hover: "hover:border-rose-500/25",
  },
  amber: {
    icon: "border-amber-500/20 bg-amber-500/10 text-amber-400",
    line: "from-amber-400/80 via-amber-500/30 to-transparent",
    glow: "bg-amber-500/10",
    value: "text-zinc-50",
    hover: "hover:border-amber-500/25",
  },
};

export default function KpiCard({
  title,
  value,
  hint,
  icon: Icon,
  accent,
  index = 0,
  loading = false,
}: {
  title: string;
  value: number | null;
  hint: string;
  icon: LucideIcon;
  accent: Accent;
  index?: number;
  loading?: boolean;
}) {
  const style = ACCENTS[accent];

  return (
    <motion.div
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, delay: index * 0.07, ease: [0.22, 1, 0.36, 1] }}
      whileHover={{ y: -3 }}
      className={`group relative overflow-hidden rounded-2xl border border-white/10 bg-zinc-900/40 p-5 backdrop-blur-sm transition-colors duration-300 ${style.hover}`}
    >
      <div className={`absolute inset-x-0 top-0 h-px bg-gradient-to-r ${style.line}`} />
      <div
        className={`pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full blur-3xl transition-opacity duration-500 group-hover:opacity-100 ${style.glow} opacity-60`}
      />

      <div className="relative flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="muted-label">{title}</p>
          <div className="mt-3 flex min-h-[2.4rem] items-baseline gap-1">
            {loading || value === null ? (
              <span className="skeleton block h-9 w-16" />
            ) : (
              <AnimatedNumber
                value={value}
                className={`text-4xl font-semibold tabular-nums tracking-tight ${style.value}`}
              />
            )}
          </div>
          <p className="mt-3 truncate text-xs text-zinc-500">{hint}</p>
        </div>

        <span
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${style.icon}`}
        >
          <Icon className="h-[18px] w-[18px]" strokeWidth={1.8} />
        </span>
      </div>
    </motion.div>
  );
}

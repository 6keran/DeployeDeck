import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export default function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className = "",
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex flex-col items-center justify-center rounded-lg border border-dashed border-line bg-white/[0.012] px-6 py-14 text-center ${className}`}
    >
      <span className="grid h-11 w-11 place-items-center rounded-lg border border-line bg-raised text-muted">
        <Icon className="h-[18px] w-[18px]" strokeWidth={1.8} />
      </span>
      <h3 className="mt-4 text-[13px] font-medium text-fg">{title}</h3>
      <p className="mt-1.5 max-w-sm text-[12px] leading-5 text-muted">{description}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

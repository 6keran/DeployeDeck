export default function Logo({ className = "" }: { className?: string }) {
  return (
    <span
      className={`grid h-8 w-8 shrink-0 place-items-center rounded-md border border-line bg-panel text-fg shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] ${className}`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4">
        <rect x="3" y="3.25" width="14" height="4" rx="1.2" fill="#fafafa" />
        <rect x="3" y="8.5" width="10" height="3.5" rx="1.2" fill="#a1a1aa" />
        <rect x="3" y="13.25" width="6" height="3.25" rx="1.2" fill="#71717a" />
      </svg>
    </span>
  );
}
